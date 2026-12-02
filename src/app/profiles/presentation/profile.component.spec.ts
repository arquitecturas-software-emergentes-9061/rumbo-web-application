import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AUTH_PORT } from '../../iam/application/iam.ports';
import { ProfileComponent } from './profile.component';

describe('ProfileComponent', () => {
  const url = environment.apiUrl + '/profiles/me';
  beforeEach(() => TestBed.configureTestingModule({
    imports: [ProfileComponent],
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: AUTH_PORT, useValue: {} }]
  }));
  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('loads and saves the current profile using the authenticated profile endpoint', () => {
    const fixture = TestBed.createComponent(ProfileComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne({ method: 'GET', url }).flush({ fullName: 'Ana Ruiz', phoneNumber: null });
    fixture.detectChanges();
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
    const fixture = TestBed.createComponent(ProfileComponent);
    const http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(url).flush({ fullName: 'Ana Ruiz', phoneNumber: null });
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
});
