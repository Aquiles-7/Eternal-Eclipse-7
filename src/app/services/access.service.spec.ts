import { TestBed } from '@angular/core/testing';
import { FakeAuthBackend, TEST_USER, fakeAccess, provideFakeSession } from '../testing/fakes';
import { makeContent } from '../testing/series-data';
import { ACCESS_SOURCE, AccessService, isAdminDoc } from './access.service';
import { AuthService } from './auth.service';

describe('isAdminDoc', () => {
  it.each([
    [{ admin: true }, true],
    [{ admin: true, enabled: false }, true],
    [{ admin: 'true' }, false],
    [{ admin: 1 }, false],
    [{ admin: false }, false],
    [{}, false],
    [undefined, false],
    [null, false],
  ])('%j → %s', (data, admin) => {
    expect(isAdminDoc(data)).toBe(admin);
  });
});

describe('AccessService', () => {
  function setup(access: unknown, backend = new FakeAuthBackend()) {
    TestBed.configureTestingModule({
      providers: provideFakeSession(makeContent([]), backend, { access }),
    });
    return { service: TestBed.inject(AccessService), source: TestBed.inject(ACCESS_SOURCE) };
  }

  it('reads the own allowedUsers document once', async () => {
    const { service, source } = setup({ admin: true });
    expect(service.isAdmin()).toBeUndefined();
    expect(await Promise.all([service.load(), service.load()])).toEqual([true, true]);
    expect(await service.load()).toBe(true);
    expect(service.isAdmin()).toBe(true);
    expect(source.loadAccess).toHaveBeenCalledTimes(1);
    expect(source.loadAccess).toHaveBeenCalledWith(TEST_USER.uid);
  });

  it('is not an admin with admin as text', async () => {
    const { service } = setup({ admin: 'true' });
    expect(await service.load()).toBe(false);
    expect(service.isAdmin()).toBe(false);
  });

  it('is not an admin without a session, and reads nothing', async () => {
    const { service, source } = setup({ admin: true }, new FakeAuthBackend(null));
    expect(await service.load()).toBe(false);
    expect(source.loadAccess).not.toHaveBeenCalled();
  });

  it('tries again after a failed read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { service } = setup({ admin: true });
    const source = TestBed.inject(ACCESS_SOURCE);
    vi.mocked(source.loadAccess).mockRejectedValueOnce(new Error('offline'));
    expect(await service.load()).toBe(false);
    expect(service.isAdmin()).toBeUndefined();
    expect(await service.load()).toBe(true);
  });

  it('forgets the answer on sign-out', async () => {
    const { service } = setup({ admin: true });
    await service.load();
    await TestBed.inject(AuthService).logout();
    expect(service.isAdmin()).toBeUndefined();
  });

  it('exposes a fake that returns the given fields', async () => {
    expect(await fakeAccess({ admin: true }).loadAccess('x')).toEqual({ admin: true });
  });
});
