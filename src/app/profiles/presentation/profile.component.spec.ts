import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AUTH_PORT } from '../../iam/application/iam.ports';
import { AccountSecurityComponent } from './account-security.component';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
  const url = environment.apiUrl + '/profiles/me';
  const accountUrl = environment.apiUrl + '/user-accounts/me';
  const preferenceKey = 'rumbo.notice-view.profile-fixture';
  const session = { id: 'other', current: false, createdAt: '2026-01-01T12:00:00Z', expiresAt: '2026-01-08T12:00:00Z' };
  const signOut = vi.fn(() => of(void 0));

  beforeEach(() => {
    signOut.mockClear();
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    });
    TestBed.configureTestingModule({
      imports: [ProfileComponent],
      providers: [
        provideRouter([]), provideHttpClient(), provideHttpClientTesting(),
        { provide: AUTH_PORT, useValue: { currentUserId: () => 'profile-fixture', signOut } }
      ]
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.inject(HttpTestingController).verify();
  });

  function openProfile(imageUrl: string | null = null) {
    const fixture = TestBed.createComponent(ProfileComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne({ method: 'GET', url }).flush({ fullName: 'Ana Ruiz', phoneNumber: null, imageUrl });
    http.expectOne({ method: 'GET', url: accountUrl }).flush({ email: 'ana@example.test', role: 'CLINIC_ADMIN' });
    http.expectOne({ method: 'GET', url: accountUrl + '/sessions' }).flush([session]);
    fixture.detectChanges();
    return { fixture, http };
  }

  it('loads and saves the current profile using the authenticated profile endpoint', () => {
    const { fixture, http } = openProfile();
    expect(fixture.nativeElement.textContent).toContain('ana@example.test');
    expect(fixture.nativeElement.textContent).toContain('Administración de clínica');
    const name = fixture.nativeElement.querySelector('#full-name') as HTMLInputElement;
    expect(name.value).toBe('Ana Ruiz');
    name.value = '  Ana Torres  ';
    name.dispatchEvent(new Event('input'));
    fixture.componentInstance.save();
    const request = http.expectOne({ method: 'PUT', url });
    expect(request.request.body).toEqual({ fullName: 'Ana Torres', phoneNumber: null });
    request.flush({ fullName: 'Ana Torres', phoneNumber: null });
    fixture.detectChanges();
    expect(name.value).toBe('Ana Torres');
    expect(fixture.nativeElement.textContent).toContain('Cambios guardados.');
  });

  it('blocks an invalid phone and keeps edits when the server rejects a valid value', () => {
    const { fixture, http } = openProfile();
    const { form, save } = fixture.componentInstance;
    form.controls.phoneNumber.setValue('incorrecto');
    form.markAsDirty();
    save.call(fixture.componentInstance);
    http.expectNone(url);
    expect(form.controls.phoneNumber.invalid).toBe(true);
    form.controls.phoneNumber.setValue('+51 999 111 222');
    save.call(fixture.componentInstance);
    http.expectOne({ method: 'PUT', url }).flush({}, { status: 500, statusText: 'Error' });
    expect(form.controls.phoneNumber.value).toBe('+51 999 111 222');
    expect(form.dirty).toBe(true);
    expect(fixture.componentInstance.error()).toContain('No pudimos guardar');
  });

  it('shows the saved photo in the account shortcut and falls back if the image fails', () => {
    const imageUrl = 'https://example.test/saved.png';
    const { fixture } = openProfile(imageUrl);
    const avatar: HTMLAnchorElement = fixture.nativeElement.querySelector('.avatar-link');
    expect(avatar.getAttribute('href')).toBe('/profile');
    const image = avatar.querySelector('img')!;
    expect(image.src).toBe(imageUrl);

    image.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(avatar.querySelector('img')).toBeNull();
    expect(avatar.querySelector('svg')).not.toBeNull();
  });

  it('uploads and removes a profile photo while keeping edits to personal data', () => {
    const { fixture, http } = openProfile();
    const profile = fixture.componentInstance;
    const file = new File(['picture'], 'perfil.png', { type: 'image/png' });
    const input: HTMLInputElement = fixture.nativeElement.querySelector('#profile-photo');
    Object.defineProperty(input, 'files', { value: { item: () => file } });
    profile.form.controls.fullName.setValue('Ana Torres');

    input.dispatchEvent(new Event('change'));
    const upload = http.expectOne({ method: 'PUT', url: url + '/image' });
    expect(upload.request.body.get('image')).toBe(file);
    upload.flush({ imageUrl: 'https://example.test/perfil.png' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('img[alt="Foto de perfil"]').src).toBe('https://example.test/perfil.png');
    expect(fixture.nativeElement.querySelector('.avatar-link img').src).toBe('https://example.test/perfil.png');

    profile.removePhoto();
    http.expectOne({ method: 'DELETE', url: url + '/image' }).flush({ imageUrl: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.avatar-link img')).toBeNull();
    expect(profile.imageUrl()).toBeNull();
    expect(profile.form.controls.fullName.value).toBe('Ana Torres');
  });

  it('changes the password only when confirmed and refreshes the list of active sessions', () => {
    const { fixture, http } = openProfile();
    const security: AccountSecurityComponent = fixture.debugElement.query(By.directive(AccountSecurityComponent)).componentInstance;
    security.form.setValue({ currentPassword: 'Oldpass9', newPassword: 'Newpass9', confirmPassword: 'Otherpass9' });
    security.changePassword();
    http.expectNone(accountUrl + '/password');
    expect(security.passwordError()).toContain('no coinciden');

    security.form.controls.confirmPassword.setValue('Newpass9');
    security.changePassword();
    const request = http.expectOne({ method: 'PATCH', url: accountUrl + '/password' });
    expect(request.request.body).toEqual({ currentPassword: 'Oldpass9', newPassword: 'Newpass9' });
    request.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne(accountUrl + '/sessions').flush([]);
    expect(security.sessions()).toEqual([]);
    expect(security.form.controls.newPassword.value).toBe('');
    expect(security.changed()).toBe(true);
  });

  it('closes another session through the API and the current session through sign out', () => {
    const { fixture, http } = openProfile();
    const security: AccountSecurityComponent = fixture.debugElement.query(By.directive(AccountSecurityComponent)).componentInstance;
    security.endSelectedSession();
    http.expectNone(accountUrl + '/sessions/other');
    security.confirmEnd.set(session);
    security.endSelectedSession();
    http.expectOne({ method: 'DELETE', url: accountUrl + '/sessions/other' }).flush(null, { status: 204, statusText: 'No Content' });
    expect(security.sessions()).toEqual([]);
    expect(signOut).not.toHaveBeenCalled();

    security.confirmEnd.set({ ...session, id: 'current', current: true });
    security.endSelectedSession();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it('saves the initial administrative notice category for the account', () => {
    const { fixture } = openProfile();
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#notice-type');
    select.value = 'mapas';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(select.value).toBe('mapas');
    expect(localStorage.getItem(preferenceKey)).toBe('mapas');
    expect(fixture.nativeElement.querySelector('a[href="/notifications/administrative?tipo=mapas"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Preferencia guardada.');
  });
});
