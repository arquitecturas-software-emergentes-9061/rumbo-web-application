import { Injectable, inject } from '@angular/core';
import { AUTH_PORT } from '../../iam/application/iam.ports';
import { parseKind } from '../domain/model/administrative-notice.model';

@Injectable({ providedIn: 'root' })
export class NoticeViewPreference {
  private readonly auth = inject(AUTH_PORT);

  read(): string {
    const key = this.key();
    if (!key) return '';
    try { return parseKind(localStorage.getItem(key))?.slug ?? ''; }
    catch { return ''; }
  }

  save(value: string): boolean {
    const key = this.key();
    if (!key || (value && !parseKind(value))) return false;
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
      return true;
    } catch { return false; }
  }

  params(): { tipo?: string } {
    const tipo = this.read();
    return tipo ? { tipo } : {};
  }

  private key(): string | null {
    const id = this.auth.currentUserId?.();
    return id ? 'rumbo.notice-view.' + id : null;
  }
}
