import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import { Notification, NotificationPage, NotificationQuery } from '../domain/model/notification.model';

/** La API identifica la cuenta por su sesión; ninguna operación recibe un usuario u organización. */
export interface NotificationsPort {
  list(query: NotificationQuery): Observable<NotificationPage>;
  get(id: string): Observable<Notification>;
  markRead(id: string): Observable<Notification>;
  /** Marca todas las no leídas de la cuenta, sin importar el filtro, y devuelve cuántas cambiaron. */
  markAllRead(): Observable<number>;
}
export const NOTIFICATIONS_PORT = new InjectionToken<NotificationsPort>('Notification center');
