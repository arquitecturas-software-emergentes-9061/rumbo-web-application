import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subscription, finalize } from 'rxjs';
import { AUTH_PORT } from '../../iam/application/iam.ports';
import { AccountSession, MyAccountService } from '../../iam/infrastructure/my-account.service';

@Component({
  selector: 'app-account-security',
  imports: [DatePipe, ReactiveFormsModule],
  templateUrl: './account-security.component.html',
  styleUrl: './profile.component.css'
})
export class AccountSecurityComponent implements OnInit {
  private readonly account = inject(MyAccountService);
  private readonly auth = inject(AUTH_PORT);
  private readonly destroy = inject(DestroyRef);
  private sessionRequest?: Subscription;
  readonly form = inject(FormBuilder).nonNullable.group({
    currentPassword: ['', [Validators.required, Validators.maxLength(72)]],
    newPassword: ['', [Validators.required, Validators.minLength(8), Validators.maxLength(72)]],
    confirmPassword: ['', Validators.required]
  });
  readonly changing = signal(false);
  readonly passwordError = signal('');
  readonly changed = signal(false);
  readonly sessions = signal<AccountSession[]>([]);
  readonly loadingSessions = signal(false);
  readonly sessionError = signal('');
  readonly confirmEnd = signal<AccountSession | null>(null);
  readonly ending = signal(false);
  readonly sessionStatus = signal('');

  ngOnInit(): void { this.loadSessions(); }

  changePassword(): void {
    if (this.changing() || this.ending()) return;
    this.passwordError.set('');
    this.changed.set(false);
    this.form.markAllAsTouched();
    const { currentPassword, newPassword, confirmPassword } = this.form.getRawValue();
    if (this.form.invalid || !/\p{Lu}/u.test(newPassword) || !/\p{Nd}/u.test(newPassword)) {
      this.passwordError.set('Completa los campos. Usa de 8 a 72 caracteres, con una mayúscula y un número.');
      return;
    }
    if (newPassword !== confirmPassword) {
      this.passwordError.set('Las contraseñas nuevas no coinciden.');
      return;
    }
    this.changing.set(true);
    this.form.disable();
    this.account.changePassword(currentPassword, newPassword).pipe(
      takeUntilDestroyed(this.destroy),
      finalize(() => { this.changing.set(false); this.form.enable(); })
    ).subscribe({
      next: () => {
        this.form.reset();
        this.changed.set(true);
        this.confirmEnd.set(null);
        this.loadSessions();
      },
      error: (error: HttpErrorResponse) => this.passwordError.set(error.error?.errors?.currentPassword
        ? 'La contraseña actual es incorrecta.'
        : 'No pudimos cambiar la contraseña. Revisa los datos e inténtalo de nuevo.')
    });
  }

  loadSessions(): void {
    this.sessionRequest?.unsubscribe();
    this.loadingSessions.set(true);
    this.sessionError.set('');
    this.sessionRequest = this.account.sessions().pipe(
      takeUntilDestroyed(this.destroy),
      finalize(() => this.loadingSessions.set(false))
    ).subscribe({
      next: sessions => this.sessions.set(sessions),
      error: () => this.sessionError.set('No pudimos consultar tus sesiones.')
    });
  }

  endSelectedSession(): void {
    const session = this.confirmEnd();
    if (!session || this.ending() || this.changing() || this.loadingSessions()) return;
    this.ending.set(true);
    this.sessionError.set('');
    this.sessionStatus.set('');
    const request = session.current ? this.auth.signOut() : this.account.endSession(session.id);
    request.pipe(
      takeUntilDestroyed(this.destroy),
      finalize(() => this.ending.set(false))
    ).subscribe({
      next: () => {
        this.sessions.update(sessions => sessions.filter(item => item.id !== session.id));
        this.confirmEnd.set(null);
        this.sessionStatus.set('Sesión cerrada.');
      },
      error: () => this.sessionError.set('No pudimos cerrar esa sesión. Intenta de nuevo.')
    });
  }
}
