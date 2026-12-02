import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { AdminShellComponent } from '../../shared/presentation/admin-shell/admin-shell.component';
import { ProfileDetails } from '../domain/profile-details';
import { ProfileService } from '../infrastructure/profile.service';

@Component({
  selector: 'app-profile',
  imports: [AdminShellComponent, ReactiveFormsModule],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css'
})
export class ProfileComponent implements OnInit {
  private readonly service = inject(ProfileService);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', [Validators.required, Validators.maxLength(255)]],
    phoneNumber: ['', Validators.maxLength(30)]
  });
  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal(false);

  ngOnInit(): void { this.load(); }

  load(): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.service.load().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.busy.set(false))
    ).subscribe({
      next: profile => {
        this.setProfile(profile);
        this.ready.set(true);
      },
      error: (error: HttpErrorResponse) => this.error.set(error.status === 404
        ? 'Todavía no encontramos tu perfil. Vuelve a cargarlo en unos momentos.'
        : 'No pudimos cargar tu perfil. Intenta de nuevo.')
    });
  }

  save(): void {
    if (this.busy() || !this.ready() || !this.form.dirty) return;
    this.error.set('');
    this.saved.set(false);
    this.form.markAllAsTouched();
    const raw = this.form.getRawValue();
    const fullName = raw.fullName.trim();
    const phoneNumber = raw.phoneNumber.trim() || null;
    if (!fullName) this.form.controls.fullName.setErrors({ required: true });
    if (phoneNumber && !this.validPhone(phoneNumber)) this.form.controls.phoneNumber.setErrors({ format: true });
    if (this.form.invalid) return;
    this.busy.set(true);
    this.form.disable();
    this.service.save({ fullName, phoneNumber }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.form.enable();
        this.busy.set(false);
      })
    ).subscribe({
      next: profile => {
        this.setProfile(profile);
        this.saved.set(true);
      },
      error: (error: HttpErrorResponse) => this.error.set(error.status === 400
        ? 'Revisa el nombre y el teléfono antes de guardar.'
        : 'No pudimos guardar los cambios. Intenta de nuevo.')
    });
  }

  private validPhone(value: string): boolean {
    return value.length >= 6 && value.length <= 30 && /^\+?[0-9 ()-]+$/.test(value) && /[0-9]/.test(value);
  }

  private setProfile(profile: ProfileDetails): void {
    this.form.reset({ fullName: profile.fullName, phoneNumber: profile.phoneNumber ?? '' });
  }
}
