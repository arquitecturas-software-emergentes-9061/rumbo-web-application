import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { NotificationsPort } from '../application/communications.ports';
import { Notification, NotificationPage, NotificationQuery, PAGE_SIZE } from '../domain/model/notification.model';

@Injectable({ providedIn: 'root' })
export class NotificationsService implements NotificationsPort {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/notifications';
  /** El panel está en español, sea cual sea el idioma del navegador. */
  private readonly headers = { 'Accept-Language': 'es-PE' };

  list(query: NotificationQuery) {
    const params = new HttpParams().set('unread', query.unreadOnly).set('page', query.page).set('size', PAGE_SIZE);
    return this.http.get<NotificationPage>(this.url, { params, headers: this.headers });
  }

  get(id: string) {
    return this.http.get<Notification>(this.item(id), { headers: this.headers });
  }

  private item(id: string): string { return `${this.url}/${encodeURIComponent(id)}`; }
}
