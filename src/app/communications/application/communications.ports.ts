import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import { Notification, NotificationPage, NotificationQuery } from '../domain/model/notification.model';

/** La API identifica la cuenta por su sesión; ninguna operación recibe un usuario u organización. */
export interface NotificationsPort {
  list(query: NotificationQuery): Observable<NotificationPage>;
  get(id: string): Observable<Notification>;
}
export const NOTIFICATIONS_PORT = new InjectionToken<NotificationsPort>('Notification center');
