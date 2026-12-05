import { Injectable, InjectionToken, inject } from '@angular/core';
import {
  ImportPlan,
  SeasonEntry,
  SeriesCounts,
  SeriesData,
  SeriesFields,
} from '../models/series.model';
import { AdminError } from './admin-error';
import { ContentCache } from './content-cache';
import {
  RawDoc,
  countEpisodes,
  parseSeriesContent,
  validateCatalogDoc,
  validateSeasonDoc,
  validateSeriesDoc,
} from './series-content';
import { SERIES_SOURCE, SeriesService, SeriesSource } from './series.service';

/** Reads and writes of the admin panel (besides the reads of `SERIES_SOURCE`). */
export interface AdminBackend {
  loadSeriesDoc(id: string): Promise<RawDoc | undefined>;
  saveCatalog(title: string, expected: number | null): Promise<void>;
  createSeries(id: string, fields: SeriesFields): Promise<void>;
  updateSeries(id: string, fields: SeriesFields, expected: number): Promise<void>;
  saveSeason(
    seriesId: string,
    season: SeasonEntry,
    counts: SeriesCounts,
    expected: number,
    isNew: boolean,
  ): Promise<void>;
  deleteSeason(
    seriesId: string,
    seasonId: string,
    counts: SeriesCounts,
    expected: number,
  ): Promise<void>;
  deleteSeries(id: string, seasonIds: readonly string[], expected: number): Promise<void>;
  importCatalog(plan: ImportPlan): Promise<void>;
}

const firebaseBackend = () => import('../firebase/firebase-backend');

/** Backend of the admin panel. Overridable in tests. */
export const ADMIN_BACKEND = new InjectionToken<AdminBackend>('ADMIN_BACKEND', {
  providedIn: 'root',
  factory: () => ({
    loadSeriesDoc: (id) => firebaseBackend().then((m) => m.loadSeriesDoc(id)),
    saveCatalog: (title, expected) => firebaseBackend().then((m) => m.saveCatalog(title, expected)),
    createSeries: (id, fields) => firebaseBackend().then((m) => m.createSeries(id, fields)),
    updateSeries: (id, fields, expected) =>
      firebaseBackend().then((m) => m.updateSeries(id, fields, expected)),
    saveSeason: (seriesId, season, counts, expected, isNew) =>
      firebaseBackend().then((m) => m.saveSeason(seriesId, season, counts, expected, isNew)),
    deleteSeason: (seriesId, seasonId, counts, expected) =>
      firebaseBackend().then((m) => m.deleteSeason(seriesId, seasonId, counts, expected)),
    deleteSeries: (id, seasonIds, expected) =>
      firebaseBackend().then((m) => m.deleteSeries(id, seasonIds, expected)),
    importCatalog: (plan) => firebaseBackend().then((m) => m.importCatalog(plan)),
  }),
});

/** One row of the series list in the panel, also for invalid documents. */
export interface AdminSeriesRow {
  id: string;
  title: string;
  seasonCount: number;
  episodeCount: number;
  /** Problems of the stored document; empty when it is valid. */
  problems: string[];
}

export interface AdminCatalog {
  title: string;
  /** `updatedAt` of `settings/catalog`; `null` when the document or the field is missing. */
  updatedAt: number | null;
  series: AdminSeriesRow[];
}

export interface AdminSeason {
  /** Document id (normally the number as text). */
  id: string;
  entry: SeasonEntry;
  problems: string[];
}

/** A series being edited: its fields, its version and every season document. */
export interface AdminSeries {
  id: string;
  fields: SeriesFields;
  /** Version of the whole series (seasons included), checked by every write. */
  updatedAt: number;
  seasons: AdminSeason[];
  problems: string[];
}

/** What an import would write, or why it cannot. */
export interface ImportSummary {
  /** `null` when `content/series` cannot be imported (see `problems`). */
  plan: ImportPlan | null;
  seriesCount: number;
  seasonCount: number;
  episodeCount: number;
  problems: string[];
}

/** Backup file: the whole catalog in the `content/series` format. */
export interface CatalogExport {
  filename: string;
  json: string;
}

/** Placeholder `updatedAt` to validate a document before the server sets the real one. */
const PENDING_TIMESTAMP = 0;

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function integer(value: unknown, fallback = 0): number {
  return Number.isInteger(value) ? (value as number) : fallback;
}

function timestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Fields of a series document, as far as they can be read (invalid values become empty). */
function toFields(data: unknown): SeriesFields {
  const value = record(data);
  return {
    title: text(value['title']),
    subtitle: text(value['subtitle']),
    synopsis: text(value['synopsis']),
    image: text(value['image']),
    backdrop: text(value['backdrop']),
  };
}

/** A season document as an entry, as far as it can be read, so it can still be fixed. */
function toSeason(id: string, data: unknown): SeasonEntry {
  const value = record(data);
  const episodes = Array.isArray(value['episodes']) ? value['episodes'] : [];
  return {
    number: integer(value['number'], Number(id) || 0),
    title: text(value['title']),
    image: text(value['image']),
    episodes: episodes.map((item) => {
      const episode = record(item);
      return {
        number: integer(episode['number']),
        title: text(episode['title']),
        driveLink: text(episode['driveLink']),
        image: text(episode['image']),
      };
    }),
  };
}

function byNumber(a: SeasonEntry, b: SeasonEntry): number {
  return a.number - b.number;
}

function throwIfInvalid(problems: string[]): void {
  if (problems.length > 0) {
    throw new AdminError('invalid', `Invalid data:\n- ${problems.join('\n- ')}`);
  }
}

/**
 * Everything the admin panel reads and writes. Reads tolerate invalid documents (so they can
 * be fixed or deleted); writes are validated with the same checks as the public reads and
 * `firestore.rules`. Every write makes the public pages read Firestore again.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private readonly backend = inject(ADMIN_BACKEND);
  private readonly content = inject(SeriesService);
  private readonly cache = inject(ContentCache);
  private readonly freshSource = inject(SERIES_SOURCE);
  /**
   * Always Firestore, never the session cache of the public pages; a permission error clears
   * that cache.
   */
  private readonly source: SeriesSource = {
    loadCatalog: () => this.read(this.freshSource.loadCatalog()),
    loadSeasons: (seriesId) => this.read(this.freshSource.loadSeasons(seriesId)),
    loadLegacy: () => this.read(this.freshSource.loadLegacy()),
  };

  async loadCatalog(): Promise<AdminCatalog> {
    const snapshot = await this.source.loadCatalog();
    const settings = record(snapshot.settings);
    return {
      title: text(settings['title']),
      updatedAt: snapshot.settings === undefined ? null : timestamp(settings['updatedAt']),
      series: snapshot.series
        .map((doc) => {
          const value = record(doc.data);
          return {
            id: doc.id,
            title: text(value['title']),
            seasonCount: integer(value['seasonCount']),
            episodeCount: integer(value['episodeCount']),
            problems: validateSeriesDoc(doc.id, doc.data),
          };
        })
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    };
  }

  /** A series with all its season documents; `null` when it does not exist. */
  async loadSeries(id: string): Promise<AdminSeries | null> {
    const [doc, seasons] = await Promise.all([
      this.read(this.backend.loadSeriesDoc(id)),
      this.source.loadSeasons(id),
    ]);
    if (!doc) {
      return null;
    }
    return {
      id,
      fields: toFields(doc.data),
      updatedAt: timestamp(record(doc.data)['updatedAt']) ?? 0,
      problems: validateSeriesDoc(id, doc.data),
      seasons: seasons
        .map((season) => ({
          id: season.id,
          entry: toSeason(season.id, season.data),
          problems: validateSeasonDoc(id, season.id, season.data),
        }))
        .sort((a, b) => byNumber(a.entry, b.entry)),
    };
  }

  async saveCatalog(title: string, expected: number | null): Promise<void> {
    throwIfInvalid(validateCatalogDoc({ title, updatedAt: PENDING_TIMESTAMP }));
    await this.after(this.backend.saveCatalog(title, expected));
  }

  async createSeries(id: string, fields: SeriesFields): Promise<void> {
    throwIfInvalid(this.seriesProblems(id, fields, { seasonCount: 0, episodeCount: 0 }));
    await this.after(this.backend.createSeries(id, fields));
  }

  async updateSeries(series: AdminSeries, fields: SeriesFields): Promise<void> {
    throwIfInvalid(this.seriesProblems(series.id, fields, this.counts(series.seasons)));
    await this.after(this.backend.updateSeries(series.id, fields, series.updatedAt));
  }

  /** Creates (`isNew`) or replaces a season, with the series counts updated atomically. */
  async saveSeason(series: AdminSeries, entry: SeasonEntry, isNew: boolean): Promise<void> {
    const id = String(entry.number);
    throwIfInvalid(validateSeasonDoc(series.id, id, { ...entry, updatedAt: PENDING_TIMESTAMP }));
    if (isNew && series.seasons.some((season) => season.id === id)) {
      throw new AdminError('season-exists', `Season ${id} already exists`);
    }
    const others = series.seasons.filter((season) => season.id !== id);
    const counts = this.counts([...others, { id, entry, problems: [] }]);
    await this.after(this.backend.saveSeason(series.id, entry, counts, series.updatedAt, isNew));
  }

  async deleteSeason(series: AdminSeries, seasonId: string): Promise<void> {
    const counts = this.counts(series.seasons.filter((season) => season.id !== seasonId));
    await this.after(this.backend.deleteSeason(series.id, seasonId, counts, series.updatedAt));
  }

  async deleteSeries(series: AdminSeries): Promise<void> {
    const seasonIds = series.seasons.map((season) => season.id);
    await this.after(this.backend.deleteSeries(series.id, seasonIds, series.updatedAt));
  }

  /**
   * Reads `content/series` and checks that it can be copied to the new model: the collection
   * must be empty and every document valid with the rules of the new model.
   */
  async prepareImport(): Promise<ImportSummary> {
    const empty: ImportSummary = {
      plan: null,
      seriesCount: 0,
      seasonCount: 0,
      episodeCount: 0,
      problems: [],
    };
    if ((await this.source.loadCatalog()).series.length > 0) {
      return { ...empty, problems: ['Ya hay series en la colección "series".'] };
    }
    let data: SeriesData;
    try {
      data = parseSeriesContent(await this.source.loadLegacy());
    } catch (error) {
      console.error(error);
      return {
        ...empty,
        problems: [`content/series no es válido: ${(error as Error).message ?? error}`],
      };
    }
    const plan: ImportPlan = {
      title: data.title ?? '',
      series: data.series.map((series) => ({
        id: series.id,
        fields: {
          title: series.title,
          subtitle: series.subtitle,
          synopsis: series.synopsis,
          image: series.image,
          backdrop: series.backdrop ?? '',
        },
        seasons: series.seasons,
      })),
    };
    const problems = [
      ...validateCatalogDoc({ title: plan.title, updatedAt: PENDING_TIMESTAMP }),
      ...plan.series.flatMap((series) => [
        ...this.seriesProblems(series.id, series.fields, countEpisodes(series.seasons)),
        ...series.seasons.flatMap((season) =>
          validateSeasonDoc(series.id, String(season.number), {
            ...season,
            updatedAt: PENDING_TIMESTAMP,
          }),
        ),
      ]),
    ];
    const seasons = plan.series.flatMap((series) => series.seasons);
    return {
      plan: problems.length === 0 ? plan : null,
      seriesCount: plan.series.length,
      seasonCount: seasons.length,
      episodeCount: seasons.reduce((total, season) => total + season.episodes.length, 0),
      problems,
    };
  }

  async runImport(plan: ImportPlan): Promise<void> {
    await this.after(this.backend.importCatalog(plan));
  }

  /**
   * The whole catalog in the `content/series` format (several series), so a backup can be
   * pasted back there or imported. While the collection is empty, `content/series` itself.
   */
  async exportCatalog(now = new Date()): Promise<CatalogExport> {
    const snapshot = await this.source.loadCatalog();
    let data: SeriesData;
    if (snapshot.series.length === 0) {
      data = parseSeriesContent(await this.source.loadLegacy());
    } else {
      const title = text(record(snapshot.settings)['title']);
      const ids = snapshot.series.map((doc) => doc.id).sort();
      const docs = new Map(snapshot.series.map((doc) => [doc.id, doc.data]));
      const seasons = await Promise.all(ids.map((id) => this.source.loadSeasons(id)));
      data = {
        ...(title ? { title } : {}),
        series: ids.map((id, index) => ({
          id,
          ...toFields(docs.get(id)),
          seasons: seasons[index].map((season) => toSeason(season.id, season.data)).sort(byNumber),
        })),
      };
    }
    const date = now.toISOString().slice(0, 10);
    return { filename: `catalogo-${date}.json`, json: `${JSON.stringify(data, null, 2)}\n` };
  }

  private seriesProblems(id: string, fields: SeriesFields, counts: SeriesCounts): string[] {
    return validateSeriesDoc(id, { ...fields, ...counts, updatedAt: PENDING_TIMESTAMP });
  }

  private counts(seasons: readonly AdminSeason[]): SeriesCounts {
    return countEpisodes(seasons.map((season) => season.entry));
  }

  /** A read whose permission error also clears the content cache. */
  private async read<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (error) {
      this.cache.clearIfDenied(error);
      throw error;
    }
  }

  /**
   * Runs a write; once it is done (or failed), the public pages read everything again from
   * Firestore: `invalidate()` also clears the session cache.
   */
  private async after(write: Promise<void>): Promise<void> {
    try {
      await write;
    } finally {
      this.content.invalidate();
    }
  }
}
