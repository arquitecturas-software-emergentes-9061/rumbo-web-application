import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { UserAccountResponse } from '../domain/model/auth.model';

export interface AccountSession {
  id: string;
  current: boolean;
  createdAt: string;
  expiresAt: string;
}

@Injectable({ providedIn: 'root' })
export class MyAccountService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/user-accounts/me';

  load() { return this.http.get<UserAccountResponse>(this.url); }

  changePassword(currentPassword: string, newPassword: string) {
    return this.http.patch<void>(this.url + '/password', { currentPassword, newPassword });
  }

  sessions() { return this.http.get<AccountSession[]>(this.url + '/sessions'); }

  endSession(id: string) {
    return this.http.delete<void>(this.url + '/sessions/' + encodeURIComponent(id));
  }
}
