import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NOTICE_KINDS } from '../../communications/domain/model/administrative-notice.model';
import { NoticeViewPreference } from '../../communications/infrastructure/notice-view-preference';
import { UserAccountResponse } from '../../iam/domain/model/auth.model';
import { MyAccountService } from '../../iam/infrastructure/my-account.service';
import { AccountSecurityComponent } from './account-security.component';
import { finalize } from 'rxjs';
import { AdminShellComponent } from '../../shared/presentation/admin-shell/admin-shell.component';
import { ProfileDetails } from '../domain/profile-details';
import { ProfileService } from '../infrastructure/profile.service';

@Component({
  selector: 'app-profile',
  imports: [AdminShellComponent, ReactiveFormsModule, RouterLink, AccountSecurityComponent],
  templateUrl: './profile.component.html',
  styleUrl: './profile.component.css'
})
export class ProfileComponent implements OnInit {
  private readonly service = inject(ProfileService);
  private readonly accounts = inject(MyAccountService);
  private readonly notices = inject(NoticeViewPreference);
  readonly account = signal<UserAccountResponse | null>(null);
  readonly accountUnavailable = signal(false);
  readonly imageUrl = signal<string | null>(null);
  readonly photoBusy = signal(false);
  readonly photoMessage = signal('');
  readonly photoError = signal('');
  readonly noticeKinds = NOTICE_KINDS;
  readonly noticeType = signal(this.notices.read());
  readonly noticeSaved = signal(false);
  readonly noticeError = signal(false);
  private readonly destroyRef = inject(DestroyRef);
  readonly form = inject(FormBuilder).nonNullable.group({
    fullName: ['', [Validators.required, Validators.maxLength(255)]],
    phoneNumber: ['', Validators.maxLength(30)]
  });
  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly saved = signal(false);

  ngOnInit(): void {
    this.load();
    this.accounts.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: account => this.account.set(account),
      error: () => this.accountUnavailable.set(true)
    });
  }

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
    if (this.busy() || this.photoBusy() || !this.ready() || !this.form.dirty) return;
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

  updateNotice(value: string): void {
    const saved = this.notices.save(value);
    this.noticeSaved.set(saved);
    this.noticeError.set(!saved);
    if (saved) this.noticeType.set(value);
  }

  selectPhoto(input: HTMLInputElement): void {
    const file = input.files?.item(0);
    input.value = '';
    if (!file || this.busy() || this.photoBusy()) return;
    this.photoMessage.set('');
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      this.photoError.set('Elige una imagen JPEG o PNG de hasta 5 MB.');
      return;
    }
    this.changePhoto(this.service.uploadPhoto(file), 'Foto actualizada.');
  }

  removePhoto(): void {
    if (!this.imageUrl() || this.busy() || this.photoBusy()) return;
    this.changePhoto(this.service.removePhoto(), 'Foto eliminada.');
  }

  private changePhoto(request: ReturnType<ProfileService['uploadPhoto']>, message: string): void {
    this.photoBusy.set(true);
    this.photoError.set('');
    this.photoMessage.set('');
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.photoBusy.set(false))
    ).subscribe({
      next: profile => {
        this.imageUrl.set(profile.imageUrl ?? null);
        this.photoMessage.set(message);
      },
      error: () => this.photoError.set('No pudimos actualizar la foto. Intenta de nuevo.')
    });
  }

  private validPhone(value: string): boolean {
    return value.length >= 6 && value.length <= 30 && /^\+?[0-9 ()-]+$/.test(value) && /[0-9]/.test(value);
  }

  private setProfile(profile: ProfileDetails): void {
    this.imageUrl.set(profile.imageUrl ?? null);
    this.form.reset({ fullName: profile.fullName, phoneNumber: profile.phoneNumber ?? '' });
  }
}
