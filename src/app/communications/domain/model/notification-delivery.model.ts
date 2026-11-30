/** Estado de entrega de una notificación en su canal, tal como lo entrega la API. */
export interface NotificationDelivery {
  notificationId: string;
  channel: string;
  status: string;
  /** Ya no habrá más intentos; en ese caso `nextAttemptAt` es nulo. */
  finalState: boolean;
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
}

const STATUS_LABELS = new Map([
  ['SENT', 'Enviada'],
  ['PENDING', 'Pendiente de envío'],
  ['RETRY_PENDING', 'Pendiente de reintento'],
  ['FAILED', 'Fallida']
]);

const CHANNEL_LABELS = new Map([
  ['IN_APP', 'En la aplicación'],
  ['EMAIL', 'Correo electrónico']
]);

/** Un estado que la web aún no conoce no se interpreta como éxito ni como fallo. */
export const deliveryStatusLabel = (status: string): string => STATUS_LABELS.get(status) ?? 'Estado no disponible';

export const channelLabel = (channel: string): string => CHANNEL_LABELS.get(channel) ?? 'Otro canal';

/** Una entrega enviada o aún sin intentar no necesita mostrar cuántos intentos lleva. */
export const showsAttempts = (status: string): boolean => status !== 'SENT' && status !== 'PENDING';
