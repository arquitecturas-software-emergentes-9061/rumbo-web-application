import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { NotificationsPort } from '../application/communications.ports';
import { NoticeSite } from '../domain/model/administrative-notice.model';
import { NotificationDelivery } from '../domain/model/notification-delivery.model';
import { Notification, NotificationPage, NotificationQuery, PAGE_SIZE } from '../domain/model/notification.model';

@Injectable({ providedIn: 'root' })
export class NotificationsService implements NotificationsPort {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/notifications';
  /** El panel está en español, sea cual sea el idioma del navegador. */
  private readonly headers = { 'Accept-Language': 'es-PE' };

  list(query: NotificationQuery) {
    let params = new HttpParams().set('unread', query.unreadOnly).set('page', query.page).set('size', query.size ?? PAGE_SIZE);
    // Varios tipos viajan como `type` repetido; la API devuelve los que coinciden con cualquiera.
    for (const type of query.types ?? []) params = params.append('type', type);
    if (query.siteId) params = params.set('siteId', query.siteId);
    if (query.priority) params = params.set('priority', query.priority);
    return this.http.get<NotificationPage>(this.url, { params, headers: this.headers });
  }

  get(id: string) {
    return this.http.get<Notification>(this.item(id), { headers: this.headers });
  }

  delivery(id: string) {
    return this.http.get<NotificationDelivery>(this.item(id) + '/delivery');
  }

  markRead(id: string) {
    return this.http.post<Notification>(this.item(id) + '/read', null, { headers: this.headers });
  }

  markAllRead() {
    return this.http.post<{ updated: number }>(this.url + '/read-all', null).pipe(map(result => result.updated));
  }

  listSites() {
    return this.http.get<NoticeSite[]>(environment.apiUrl + '/sites');
  }

  private item(id: string): string { return `${this.url}/${encodeURIComponent(id)}`; }
}
