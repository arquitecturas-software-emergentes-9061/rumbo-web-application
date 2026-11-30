import { channelLabel, deliveryStatusLabel, showsAttempts } from './notification-delivery.model';

describe('Notification delivery model', () => {
  it.each([
    ['SENT', 'Enviada', false], ['PENDING', 'Pendiente de envío', false],
    ['RETRY_PENDING', 'Pendiente de reintento', true], ['FAILED', 'Fallida', true],
    ['OTHER', 'Estado no disponible', true]
  ])('describes the status %s', (status, label, attempts) => {
    expect(deliveryStatusLabel(status)).toBe(label);
    expect(showsAttempts(status)).toBe(attempts);
  });

  it.each([['IN_APP', 'En la aplicación'], ['EMAIL', 'Correo electrónico'], ['SMS', 'Otro canal']])(
    'names the channel %s', (channel, label) => expect(channelLabel(channel)).toBe(label));
});
