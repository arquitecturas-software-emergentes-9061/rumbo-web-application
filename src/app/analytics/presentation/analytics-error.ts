import { HttpErrorResponse } from '@angular/common/http';

export function analyticsError(error: HttpErrorResponse, fallback: string): string {
  if (error.status === 0) return 'No hay conexión con la API. Intenta de nuevo.';
  if (error.status === 403) return 'Tu cuenta no tiene permiso para ver esta sede.';
  if (error.error?.code === 'INVALID_DATE_RANGE') return 'La API no acepta ese periodo. Elige otras fechas.';
  if (error.status === 503) return 'Las métricas no están disponibles por ahora. Intenta más tarde.';
  return fallback;
}
