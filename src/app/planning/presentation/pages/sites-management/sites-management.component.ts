import QRCode from 'qrcode';
import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ValidatorFn, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, catchError, finalize, forkJoin, of, switchMap } from 'rxjs';
import { SITES_PORT } from '../../../application/planning.ports';
import { ClinicOrganization, Floor, Site } from '../../../domain/model/site-floor.model';
import { AdminShellComponent } from '../../../../shared/presentation/admin-shell/admin-shell.component';

const trimmedLength = (minimum: number): ValidatorFn => control =>
  typeof control.value === 'string' && control.value.trim().length >= minimum ? null : { required: true };

@Component({
  selector: 'app-sites-management',
  imports: [ReactiveFormsModule, RouterLink, AdminShellComponent],
  templateUrl: './sites-management.component.html',
  styleUrl: './sites-management.component.css'
})
export class SitesManagementComponent implements OnInit {
  private readonly fb = inject(FormBuilder).nonNullable;
  private readonly service = inject(SITES_PORT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly editorFirstField = viewChild<ElementRef<HTMLInputElement>>('editorFirstField');
  private readonly nextAction = viewChild<ElementRef<HTMLElement>>('nextAction');
  private readonly pageHeading = viewChild<ElementRef<HTMLElement>>('pageHeading');
  private editorTrigger: HTMLElement | null = null;
  private readonly floorSelection = new Subject<string | null>();

  readonly organization = signal<ClinicOrganization | null>(null);
  readonly sites = signal<Site[]>([]);
  readonly selectedSiteId = signal<string | null>(null);
  readonly selectedSite = computed(() => this.sites().find(site => site.id === this.selectedSiteId()) ?? null);
  readonly visitorVisible = signal<boolean | null>(null);
  readonly updatingVisibility = signal(false);
  readonly visibilityError = signal<string | null>(null);
  readonly receptionQr = signal<string | null>(null);
  readonly floors = signal<Floor[]>([]);
  readonly loading = signal(true);
  readonly floorsLoading = signal(false);
  readonly loadFailed = signal(false);
  readonly floorError = signal<string | null>(null);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly success = signal<string | null>(null);
  readonly editor = signal<'clinic' | 'site' | 'floor' | null>(null);
  readonly editingSiteId = signal<string | null>(null);
  readonly editingFloor = signal<Floor | null>(null);
  readonly setupStep = computed(() => {
    if (!this.organization()) return 1;
    if (this.sites().length === 0) return 2;
    if (!this.floorsLoading() && !this.floorError() && this.floors().length === 0) return 3;
    return null;
  });
  readonly duplicateAddress = signal(false);

  readonly siteForm = this.fb.group({
    name: ['', [trimmedLength(2), Validators.maxLength(120)]],
    address: ['', [trimmedLength(1), Validators.maxLength(200)]]
  });
  readonly floorForm = this.fb.group({
    number: this.fb.control<number | null>(null, [Validators.required, Validators.min(-2147483648),
      Validators.max(2147483647), control => Number.isInteger(control.value) ? null : { integer: true }]),
    name: ['', [trimmedLength(2), Validators.maxLength(100)]],
    description: ['', Validators.maxLength(250)]
  });
  readonly clinicForm = this.fb.group({
    name: ['', [trimmedLength(1), Validators.maxLength(160)]],
    code: ['', [trimmedLength(1), Validators.maxLength(60)]],
    contactEmail: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    phone: ['', Validators.maxLength(40)]
  });

  ngOnInit(): void {
    this.floorSelection.pipe(
      switchMap(id => {
        this.visitorVisible.set(null);
        this.visibilityError.set(null);
        this.receptionQr.set(null);
        return id ? this.service.visitorVisibility(id).pipe(catchError(() => {
          this.visibilityError.set('No se pudo consultar la visibilidad.');
          return of(null);
        })) : of(null);
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(data => this.visitorVisible.set(data?.visible ?? null));
    this.floorSelection.pipe(
      switchMap(id => {
        this.floorError.set(null);
        this.floors.set([]);
        this.floorsLoading.set(id !== null);
        if (!id) return of([]);
        return this.service.loadFloors(id).pipe(
          catchError(error => {
            this.floorError.set(this.message(error, 'No se pudieron cargar los pisos.'));
            return of([]);
          }),
          finalize(() => this.floorsLoading.set(false))
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(floors => this.floors.set(floors));
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.error.set(null);
    forkJoin({ clinic: this.service.getOrganization(), sites: this.service.loadSites() }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false))
    ).subscribe({
      next: ({ clinic, sites }) => {
        this.organization.set(clinic);
        const ordered = [...sites].sort((first, second) => first.name.localeCompare(second.name));
        this.sites.set(ordered);
        const current = ordered.find(site => site.id === this.selectedSiteId());
        this.selectSite(current?.id ?? ordered[0]?.id ?? null);
      },
      error: error => {
        this.loadFailed.set(true);
        this.error.set(this.message(error, 'No se pudo cargar la estructura de la clínica.'));
      }
    });
  }

  selectSite(id: string | null): void {
    this.success.set(null);
    this.selectedSiteId.set(id);
    this.floorSelection.next(id);
  }

  toggleVisitorVisibility(siteId: string): void {
    const current = this.visitorVisible();
    if (current === null || this.updatingVisibility()) return;
    this.updatingVisibility.set(true);
    this.visibilityError.set(null);
    this.service.setVisitorVisibility(siteId, !current).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.updatingVisibility.set(false))
    ).subscribe({
      next: data => {
        if (siteId !== this.selectedSiteId()) return;
        this.visitorVisible.set(data.visible);
        if (!data.visible) this.receptionQr.set(null);
      },
      error: () => {
        if (siteId === this.selectedSiteId()) {
          this.visibilityError.set('No se pudo guardar la visibilidad. Inténtalo de nuevo.');
        }
      }
    });
  }

  async showReceptionQr(siteId: string): Promise<void> {
    try {
      const image = await QRCode.toDataURL('rumbo://site/' + siteId, { width: 320, margin: 4 });
      if (siteId === this.selectedSiteId() && this.visitorVisible()) this.receptionQr.set(image);
    } catch {
      if (siteId === this.selectedSiteId()) this.visibilityError.set('No se pudo generar el QR.');
    }
  }

  openClinic(): void {
    const clinic = this.organization();
    this.clinicForm.reset({
      name: clinic?.name ?? '', code: clinic?.code ?? '',
      contactEmail: clinic?.contactEmail ?? '', phone: clinic?.phone ?? ''
    });
    this.open('clinic');
  }

  openSite(site?: Site): void {
    this.editingSiteId.set(site?.id ?? null);
    this.siteForm.reset({ name: site?.name ?? '', address: site?.address ?? '' });
    this.open('site');
  }

  openFloor(floor?: Floor): void {
    this.editingFloor.set(floor ?? null);
    this.floorForm.reset({
      number: floor?.number ?? null, name: floor?.name ?? '', description: floor?.description ?? ''
    });
    this.open('floor');
  }

  close(): void {
    if (this.saving()) return;
    this.finishEditor();
    this.error.set(null);
    this.duplicateAddress.set(false);
  }

  saveClinic(): void {
    if (this.clinicForm.invalid) return this.clinicForm.markAllAsTouched();
    const value = this.clinicForm.getRawValue();
    const editing = this.organization() !== null;
    this.save(this.service.saveOrganization({
      name: value.name.trim(), code: value.code.trim(), contactEmail: value.contactEmail.trim(), phone: value.phone.trim() || null
    }), clinic => {
      this.organization.set(clinic);
      this.success.set(editing ? 'Datos de la clínica guardados.' : 'Clínica registrada.');
    });
  }

  clearAddressConflict(): void {
    if (!this.duplicateAddress()) return;
    this.duplicateAddress.set(false);
    this.error.set(null);
  }

  saveSite(allowDuplicateAddress = false): void {
    if (this.siteForm.invalid) return this.siteForm.markAllAsTouched();
    const id = this.editingSiteId();
    const { name, address } = this.siteForm.getRawValue();
    const request = { name: name.trim(), address: address.trim(), allowDuplicateAddress };
    this.save(id ? this.service.updateSite(id, request) : this.service.createSite(request), site => {
      this.sites.update(sites => [...sites.filter(item => item.id !== site.id), site]
        .sort((first, second) => first.name.localeCompare(second.name)));
      if (site.id !== this.selectedSiteId()) this.selectSite(site.id);
      this.success.set(id ? 'Datos de la sede guardados.' : 'Sede registrada.');
    });
  }

  saveFloor(): void {
    if (this.floorForm.invalid) return this.floorForm.markAllAsTouched();
    const site = this.selectedSite();
    const { number, name, description } = this.floorForm.getRawValue();
    if (!site || number === null) return;
    const existing = this.editingFloor();
    const data = { number, name: name.trim(), description: description.trim() };
    const request = existing
      ? this.service.updateFloor(site.id, existing.id, data)
      : this.service.createFloor(site.id, data);
    this.save(request, floor => {
      this.floors.update(floors => [...floors.filter(item => item.id !== floor.id), floor]
        .sort((first, second) => first.number - second.number));
      this.success.set(existing ? 'Cambios del piso guardados.' : 'Piso registrado.');
    });
  }

  private open(editor: 'clinic' | 'site' | 'floor'): void {
    this.duplicateAddress.set(false);
    this.error.set(null);
    this.success.set(null);
    this.editorTrigger = this.document.activeElement instanceof HTMLElement ? this.document.activeElement : null;
    this.editor.set(editor);
    afterNextRender(() => this.editorFirstField()?.nativeElement.focus(), { injector: this.injector });
  }

  private finishEditor(): void {
    const targetId = this.editorTrigger?.id;
    const headingId = this.editor() === 'floor' ? 'floors-title' : 'selected-site-title';
    this.editor.set(null);
    afterNextRender(() => {
      const target = (targetId ? this.document.getElementById(targetId) : null)
        ?? this.nextAction()?.nativeElement
        ?? this.document.getElementById(headingId)
        ?? this.pageHeading()?.nativeElement;
      target?.focus();
    }, { injector: this.injector });
  }

  private save<T>(request: Observable<T>, success: (result: T) => void): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    this.duplicateAddress.set(false);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
      next: result => { success(result); this.finishEditor(); },
      error: (error: HttpErrorResponse) => {
        this.duplicateAddress.set(this.editor() === 'site' && error.error?.code === 'SITE_ADDRESS_EXISTS');
        this.error.set(this.message(error, 'El servidor no confirmó el guardado.'));
      }
    });
  }

  private message(error: HttpErrorResponse, fallback: string): string {
    if (error.error?.code === 'SITE_ADDRESS_EXISTS') return 'Ya existe una sede con esta dirección. Puedes corregirla o guardar de todas formas.';
    if (error.error?.code === 'FLOOR_NUMBER_EXISTS') return 'Ya existe un piso con este nivel en la sede.';
    if (error.error?.code === 'PLAN_QUOTA_EXCEEDED') return 'Alcanzaste el límite de tu plan. Revisa tu suscripción para agregar más sedes o pisos.';
    if (error.error?.code === 'SUBSCRIPTION_REQUIRED') return 'Necesitas una suscripción activa para registrar una sede o un piso.';
    if (error.status === 0) return 'No hay conexión con la API. Intenta de nuevo.';
    if (error.status === 403) return 'Tu cuenta no tiene permiso para esta operación.';
    if (error.status === 404) return this.editor() === 'floor' && this.editingFloor()
      ? 'El piso ya no está disponible en esta sede.'
      : 'La sede ya no está disponible para tu cuenta.';
    if (error.status === 400) return 'Revisa los campos del formulario.';
    return fallback;
  }
}
