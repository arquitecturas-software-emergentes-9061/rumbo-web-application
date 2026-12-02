/** Notificación de la cuenta tal como la entrega la API, con los textos ya redactados. */
export interface Notification {
  id: string;
  type: string;
  channel: string;
  priority: string;
  siteId: string | null;
  title: string;
  message: string;
  detail: string | null;
  read: boolean;
  readAt: string | null;
  createdAt: string;
}

/** Página del centro. `unread` cuenta todas las no leídas de la cuenta, sin importar el filtro. */
export interface NotificationPage {
  items: Notification[];
  page: number;
  size: number;
  total: number;
  unread: number;
}

/** Consulta del centro; `page` empieza en cero, como en la API. */
export interface NotificationQuery { unreadOnly: boolean; page: number; size?: number; types?: readonly string[]; siteId?: string; priority?: string }

/** Una lectura no se deshace: una respuesta anterior a marcarla no puede devolverla a «No leída». */
export const keepRead = (current: Notification | null, incoming: Notification): Notification =>
  current?.id === incoming.id && current.read && !incoming.read
    ? { ...incoming, read: true, readAt: current.readAt } : incoming;

/** Aplica una lectura a la página visible mientras llega la lista actualizada. */
export const markInPage = (page: NotificationPage, read: Notification): NotificationPage => {
  const wasUnread = page.items.some(item => item.id === read.id && !item.read);
  return {
    ...page, items: page.items.map(item => item.id === read.id ? read : item),
    unread: wasUnread ? Math.max(0, page.unread - 1) : page.unread
  };
};

export const PAGE_SIZE = 20;

const TYPE_LABELS = new Map([
  ['WELCOME', 'Cuenta'],
  ['ACCOUNT_LOCKED', 'Seguridad'],
  ['PASSWORD_CHANGED', 'Seguridad'],
  ['SUBSCRIPTION_ACTIVATED', 'Suscripción'],
  ['INCIDENT_REPORTED', 'Incidencia'],
  ['MAP_PUBLISHED', 'Mapas'],
  ['BEACON_DEACTIVATED', 'Balizas'],
  ['SIGNAL_SURVEYS_INVALIDATED', 'Balizas']
]);

/** Un tipo que la web aún no conoce se muestra con una etiqueta genérica. */
export const typeLabel = (type: string): string => TYPE_LABELS.get(type) ?? 'Aviso';

/** Índice de la última página con datos. */
export const lastPage = (total: number, size: number): number =>
  total > 0 && size > 0 ? Math.ceil(total / size) - 1 : 0;

/** Convierte la página visible en la URL (desde 1) en el índice de la API; un valor inválido es la primera. */
export const parsePage = (value: string | null): number =>
  value !== null && /^[1-9]\d{0,5}$/.test(value) ? Number(value) - 1 : 0;
