import { vi } from 'vitest';
import {
  ImportPlan,
  SeasonEntry,
  SeriesCounts,
  SeriesData,
  SeriesFields,
} from '../models/series.model';
import { AdminError } from '../services/admin-error';
import { AdminBackend } from '../services/admin.service';
import { RawDoc } from '../services/series-content';
import { CatalogSnapshot, SeriesSource } from '../services/series.service';
import { TEST_UPDATED_AT, toFirestore } from './fakes';

type Fields = Record<string, unknown>;

/**
 * Firestore in memory for the admin panel tests: the public reads (`SeriesSource`) and the
 * admin writes (`AdminBackend`) share the same documents, with the same version checks as
 * `firestore-writes.ts`. Every write moves a fake clock, so `updatedAt` changes.
 */
export class FakeStore implements SeriesSource, AdminBackend {
  settings: Fields | undefined;
  readonly series = new Map<string, Fields>();
  readonly seasons = new Map<string, Map<string, Fields>>();
  /** `content/series` (the raw `data` field); `undefined` when it does not exist. */
  legacy: string | undefined;
  private clock = TEST_UPDATED_AT;

  /** Starts with `data` in the new model (and, optionally, `legacy` in content/series). */
  static from(data: SeriesData | null, legacy?: SeriesData): FakeStore {
    const store = new FakeStore();
    if (data) {
      const fixture = toFirestore(data);
      store.settings = fixture.settings as Fields | undefined;
      for (const doc of fixture.series) {
        store.series.set(doc.id, doc.data as Fields);
        store.seasons.set(
          doc.id,
          new Map(fixture.seasons[doc.id].map((season) => [season.id, season.data as Fields])),
        );
      }
    }
    store.legacy = legacy ? JSON.stringify(legacy) : undefined;
    return store;
  }

  /** Simulates a change made by someone else (moves `updatedAt`). */
  touchSeries(id: string, change: Fields = {}): void {
    this.series.set(id, { ...this.series.get(id), ...change, updatedAt: this.tick() });
  }

  touchCatalog(change: Fields = {}): void {
    this.settings = { title: '', ...this.settings, ...change, updatedAt: this.tick() };
  }

  private tick(): number {
    return (this.clock += 1000);
  }

  private seasonsOf(id: string): Map<string, Fields> {
    let seasons = this.seasons.get(id);
    if (!seasons) {
      seasons = new Map();
      this.seasons.set(id, seasons);
    }
    return seasons;
  }

  private check(id: string, expected: number): void {
    if (this.series.get(id)?.['updatedAt'] !== expected) {
      throw new AdminError('conflict', `series/${id} changed`);
    }
  }

  // SeriesSource

  readonly loadCatalog = vi.fn(async (): Promise<CatalogSnapshot> => ({
    settings: this.settings ? { ...this.settings } : undefined,
    series: [...this.series].map(([id, data]) => ({ id, data: { ...data } })),
  }));

  readonly loadSeasons = vi.fn(async (seriesId: string): Promise<RawDoc[]> =>
    [...(this.seasons.get(seriesId) ?? [])].map(([id, data]) => ({
      id,
      data: structuredClone(data),
    })),
  );

  readonly loadLegacy = vi.fn(async (): Promise<unknown> => this.legacy);

  // AdminBackend

  readonly loadSeriesDoc = vi.fn(async (id: string): Promise<RawDoc | undefined> => {
    const data = this.series.get(id);
    return data ? { id, data: { ...data } } : undefined;
  });

  readonly saveCatalog = vi.fn(async (title: string, expected: number | null) => {
    const current = (this.settings?.['updatedAt'] as number | undefined) ?? null;
    if (current !== expected) {
      throw new AdminError('conflict', 'settings/catalog changed');
    }
    this.settings = { title, updatedAt: this.tick() };
  });

  readonly createSeries = vi.fn(async (id: string, fields: SeriesFields) => {
    if (this.series.has(id)) {
      throw new AdminError('series-exists', id);
    }
    this.series.set(id, { ...fields, seasonCount: 0, episodeCount: 0, updatedAt: this.tick() });
  });

  readonly updateSeries = vi.fn(async (id: string, fields: SeriesFields, expected: number) => {
    this.check(id, expected);
    this.series.set(id, { ...this.series.get(id), ...fields, updatedAt: this.tick() });
  });

  readonly saveSeason = vi.fn(
    async (
      seriesId: string,
      season: SeasonEntry,
      counts: SeriesCounts,
      expected: number,
      isNew: boolean,
    ) => {
      this.check(seriesId, expected);
      const id = String(season.number);
      const seasons = this.seasonsOf(seriesId);
      if (isNew && seasons.has(id)) {
        throw new AdminError('season-exists', id);
      }
      const updatedAt = this.tick();
      seasons.set(id, { ...structuredClone(season), updatedAt });
      this.series.set(seriesId, { ...this.series.get(seriesId), ...counts, updatedAt });
    },
  );

  readonly deleteSeason = vi.fn(
    async (seriesId: string, seasonId: string, counts: SeriesCounts, expected: number) => {
      this.check(seriesId, expected);
      this.seasonsOf(seriesId).delete(seasonId);
      this.series.set(seriesId, {
        ...this.series.get(seriesId),
        ...counts,
        updatedAt: this.tick(),
      });
    },
  );

  readonly deleteSeries = vi.fn(
    async (id: string, seasonIds: readonly string[], expected: number) => {
      this.check(id, expected);
      for (const seasonId of seasonIds) {
        this.seasonsOf(id).delete(seasonId);
      }
      this.series.delete(id);
    },
  );

  readonly importCatalog = vi.fn(async (plan: ImportPlan) => {
    if (this.series.size > 0) {
      throw new AdminError('not-empty', 'series is not empty');
    }
    const updatedAt = this.tick();
    this.settings = { title: plan.title, updatedAt };
    for (const item of plan.series) {
      const withEpisodes = item.seasons.filter((season) => season.episodes.length > 0);
      this.series.set(item.id, {
        ...item.fields,
        seasonCount: withEpisodes.length,
        episodeCount: withEpisodes.reduce((total, season) => total + season.episodes.length, 0),
        updatedAt,
      });
      this.seasons.set(
        item.id,
        new Map(
          item.seasons.map((season) => [
            String(season.number),
            { ...structuredClone(season), updatedAt },
          ]),
        ),
      );
    }
  });
}
