/** Sede de la persona administradora, para nombrar y filtrar sus avisos. */
export interface NoticeSite { id: string; name: string }

/** Clase de aviso administrativo. La API consulta un solo tipo a la vez, así que cada clase es una consulta. */
export interface NoticeKind {
  /** Valor visible en la URL. */
  slug: string;
  /** Tipo de notificación de la API. */
  type: string;
  title: string;
  empty: string;
  /** Los avisos de suscripción son de toda la clínica y no tienen sede. */
  hasSite: boolean;
}

/** Los avisos de la cuenta personal (bienvenida, bloqueo, contraseña) no son administrativos. */
export const NOTICE_KINDS: readonly NoticeKind[] = [
  { slug: 'suscripcion', type: 'SUBSCRIPTION_ACTIVATED', title: 'Suscripción', empty: 'Aún no hay avisos de suscripción.', hasSite: false },
  { slug: 'mapas', type: 'MAP_PUBLISHED', title: 'Mapas', empty: 'Aún no hay cambios de mapas.', hasSite: true },
  { slug: 'incidencias', type: 'INCIDENT_REPORTED', title: 'Incidencias', empty: 'Aún no hay incidencias reportadas.', hasSite: true }
];

export interface NoticePriority { slug: string; value: string; label: string }

export const NOTICE_PRIORITIES: readonly NoticePriority[] = [
  { slug: 'alta', value: 'HIGH', label: 'Alta' },
  { slug: 'normal', value: 'NORMAL', label: 'Normal' }
];

/** Avisos que muestra cada sección del resumen. */
export const SUMMARY_SIZE = 5;

/** Un tipo inválido en la URL se descarta. */
export const parseKind = (value: string | null): NoticeKind | null =>
  NOTICE_KINDS.find(kind => kind.slug === value) ?? null;

/** Una prioridad inválida en la URL se descarta. */
export const parsePriority = (value: string | null): NoticePriority | null =>
  NOTICE_PRIORITIES.find(priority => priority.slug === value) ?? null;

/** Solo una sede propia puede llegar a la API; cualquier otra se descarta. */
export const ownSiteId = (siteId: string | null, sites: NoticeSite[] | null): string | null =>
  sites?.find(site => site.id === siteId)?.id ?? null;

/** Nombre de la sede; null si el aviso no tiene sede o si las sedes no están disponibles. */
export const siteName = (siteId: string | null, sites: NoticeSite[] | null): string | null =>
  siteId === null || sites === null ? null : sites.find(site => site.id === siteId)?.name ?? 'Sede no disponible';
