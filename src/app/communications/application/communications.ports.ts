import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';
import { NoticeSite } from '../domain/model/administrative-notice.model';
import { NotificationDelivery } from '../domain/model/notification-delivery.model';
import { Notification, NotificationPage, NotificationQuery } from '../domain/model/notification.model';

/** La API identifica la cuenta por su sesión; ninguna operación recibe un usuario u organización. */
export interface NotificationsPort {
  list(query: NotificationQuery): Observable<NotificationPage>;
  get(id: string): Observable<Notification>;
  /** Estado de entrega y canal de una notificación. */
  delivery(id: string): Observable<NotificationDelivery>;
  markRead(id: string): Observable<Notification>;
  /** Marca todas las no leídas de la cuenta, sin importar el filtro, y devuelve cuántas cambiaron. */
  markAllRead(): Observable<number>;
  /** Sedes de la persona administradora. */
  listSites(): Observable<NoticeSite[]>;
}
export const NOTIFICATIONS_PORT = new InjectionToken<NotificationsPort>('Notification center');
