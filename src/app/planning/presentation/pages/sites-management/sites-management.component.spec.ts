import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { AUTH_PORT } from '../../../../iam/application/iam.ports';
import { SITES_PORT } from '../../../application/planning.ports';
import { Floor } from '../../../domain/model/site-floor.model';
import { SitesManagementComponent } from './sites-management.component';

describe('SitesManagementComponent', () => {
  const first = { id: 'first', name: 'Sede Central', address: 'Av. Central', clinicId: 'clinic' };
  const second = { ...first, id: 'second', name: 'Sede Norte' };
  const floor = { id: 'server-floor', siteId: first.id, number: -1, name: 'Sótano', description: null };
  const service = {
    getOrganization: () => of({ id: 'clinic', name: 'Clínica', code: 'CL', contactEmail: 'c@example.test', phone: null }),
    loadSites: () => of([first, second]),
    loadFloors: vi.fn(),
    visitorVisibility: () => of({ visible: false }),
    setVisitorVisibility: vi.fn(),
    createFloor: vi.fn(),
    updateFloor: vi.fn(),
    createSite: vi.fn(),
    updateSite: vi.fn(),
  };
  let component: SitesManagementComponent;
  beforeEach(() => {
    vi.clearAllMocks();
    service.loadFloors.mockReturnValue(of([]));
    TestBed.configureTestingModule({
      imports: [SitesManagementComponent],
      providers: [provideRouter([]), { provide: SITES_PORT, useValue: service }, { provide: AUTH_PORT, useValue: {} }]
    });
    const fixture = TestBed.createComponent(SitesManagementComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows success and the server floor only after a confirmed response', () => {
    const response = new Subject<Floor>();
    service.createFloor.mockReturnValue(response);
    component.openFloor();
    component.floorForm.setValue({ number: -1, name: 'Sótano', description: '' });
    component.saveFloor();
    expect(component.success()).toBeNull();
    expect(component.floors()).toEqual([]);
    response.next(floor);
    response.complete();
    expect(component.success()).toBe('Piso registrado.');
    expect(component.floors()).toEqual([floor]);
  });

  it('shows the conflict and retains form input until explicit acknowledgement', () => {
    service.createSite.mockReturnValueOnce(throwError(() => new HttpErrorResponse({
      status: 409, error: { code: 'SITE_ADDRESS_EXISTS' }
    }))).mockReturnValueOnce(of({ ...second, id: 'new' }));
    component.openSite();
    component.siteForm.setValue({ name: second.name, address: first.address });
    component.saveSite();
    expect(component.success()).toBeNull();
    expect(component.duplicateAddress()).toBe(true);
    expect(component.siteForm.value.address).toBe(first.address);
    component.saveSite(true);
    expect(service.createSite).toHaveBeenLastCalledWith({ name: second.name, address: first.address, allowDuplicateAddress: true });
    expect(component.success()).toBe('Sede registrada.');
  });

  it('prefills an existing site, updates it, and preserves the selected floors', () => {
    const updated = { ...first, name: 'Sede Principal' };
    service.updateSite.mockReturnValue(of(updated));
    component.floors.set([floor]);
    component.openSite(first);
    expect(component.siteForm.getRawValue()).toEqual({ name: first.name, address: first.address });
    component.siteForm.controls.name.setValue(updated.name);
    component.saveSite();
    expect(service.updateSite).toHaveBeenCalledWith(first.id, {
      name: updated.name, address: first.address, allowDuplicateAddress: false
    });
    expect(component.selectedSite()).toEqual(updated);
    expect(component.floors()).toEqual([floor]);
  });

  it('prefills and updates the selected floor without creating a duplicate row', () => {
    component.floors.set([floor]);
    component.openFloor(floor);
    expect(component.floorForm.getRawValue()).toEqual({ number: -1, name: 'Sótano', description: '' });
    const updated = { ...floor, number: 0, name: 'Recepción', description: 'Entrada principal' };
    service.updateFloor.mockReturnValue(of(updated));
    component.floorForm.setValue({ number: 0, name: 'Recepción', description: 'Entrada principal' });
    component.saveFloor();
    expect(service.updateFloor).toHaveBeenCalledWith(first.id, floor.id, {
      number: 0, name: 'Recepción', description: 'Entrada principal'
    });
    expect(service.createFloor).not.toHaveBeenCalled();
    expect(component.floors()).toEqual([updated]);
    expect(component.editor()).toBeNull();
  });

  it('keeps the editor and typed values when the new floor level conflicts', () => {
    component.floors.set([floor]);
    component.openFloor(floor);
    component.floorForm.controls.number.setValue(1);
    service.updateFloor.mockReturnValue(throwError(() => new HttpErrorResponse({
      status: 409, error: { code: 'FLOOR_NUMBER_EXISTS' }
    })));
    component.saveFloor();
    expect(component.editor()).toBe('floor');
    expect(component.floorForm.controls.number.value).toBe(1);
    expect(component.error()).toContain('Ya existe un piso con este nivel');
    expect(component.floors()).toEqual([floor]);
  });

  it('does not show a late response from a previously selected site', () => {
    const previous = new Subject<Floor[]>();
    service.loadFloors.mockReturnValueOnce(previous).mockReturnValueOnce(of([]));
    component.selectSite(first.id);
    component.selectSite(second.id);
    previous.next([floor]);
    expect(component.selectedSite()?.id).toBe(second.id);
    expect(component.floors()).toEqual([]);
  });
});
