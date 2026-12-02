import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MySubscription } from '../../../domain/model/my-subscription.model';
import { MySubscriptionComponent } from './my-subscription.component';

describe('Subscription summary', () => {
  const subscription: MySubscription = {
    status: 'ACTIVE',
    plan: { code: 'BASIC', name: 'Básico', price: { amount: 39.90, currency: 'PEN' }, billingInterval: 'MONTH',
      quota: { sites: 3, floors: 10, beacons: 50 } },
    usage: { sites: { used: 2, limit: 3 }, floors: { used: 6, limit: 10 }, beacons: { used: 12, limit: 50 } },
    currentPeriodStart: '2026-11-12T12:00:00Z', currentPeriodEnd: '2026-12-12T12:00:00Z', daysRemaining: 30
  };
  let fixture: ComponentFixture<MySubscriptionComponent>;
  let element: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [MySubscriptionComponent], providers: [provideRouter([])] });
    fixture = TestBed.createComponent(MySubscriptionComponent);
    element = fixture.nativeElement;
  });

  function show(value: MySubscription, canRenew = true): void {
    fixture.componentRef.setInput('subscription', value);
    fixture.componentRef.setInput('canRenew', canRenew);
    fixture.detectChanges();
  }

  it.each([30, 1])('shows the active price, dates and %s remaining days', daysRemaining => {
    show({ ...subscription, daysRemaining });
    expect(element.textContent).toContain('S/ 39.90');
    expect(element.textContent).toContain('por mes');
    expect(element.querySelector('.badge--success')?.textContent?.trim()).toBe('Activa');
    expect(element.textContent).toContain('Vigente hasta 12/12/2026');
    expect(element.textContent).toContain(daysRemaining === 1 ? 'Queda 1 día' : 'Quedan 30 días');
  });

  it('shows one renewal action and warns about restrictions for expired plans', () => {
    show({ ...subscription, status: 'EXPIRED', daysRemaining: 0 });
    expect(element.querySelector('.badge--warning')?.textContent?.trim()).toBe('VENCIDA');
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('No podrás registrar sedes, pisos ni balizas hasta renovar.');
    const links = element.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/subscriptions/checkout?plan=BASIC');
    expect(element.textContent).toContain('12 de 50');
    expect(element.textContent).not.toContain('Quedan');
  });

  it('omits checkout when the active plan is unavailable for online renewal', () => {
    show(subscription, false);
    expect(element.querySelector('a')).toBeNull();
  });

  it('shows accessible usage limits and correct percentages', () => {
    show(subscription);
    const bars = Array.from(element.querySelectorAll('[role="progressbar"]'));
    expect(bars).toHaveLength(3);
    bars.forEach((bar, index) => {
      expect(bar.getAttribute('aria-label')).toBe(['Sedes', 'Pisos', 'Balizas'][index]);
      expect(Number(bar.getAttribute('aria-valuenow'))).toBeCloseTo([200 / 3, 60, 24][index]);
      expect(bar.getAttribute('aria-valuetext')).toBe(['2 de 3', '6 de 10', '12 de 50'][index]);
    });
  });

  it('shows unlimited consumption without percentage bars', () => {
    show({ ...subscription,
      usage: { sites: { used: 4, limit: null }, floors: { used: 20, limit: null }, beacons: { used: 100, limit: null } }
    });
    for (const used of [4, 20, 100]) expect(element.textContent).toContain(used + ' · ilimitado');
    expect(element.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('caps over-limit bars and handles zero limits', () => {
    show({ ...subscription,
      usage: { sites: { used: 4, limit: 3 }, floors: { used: 0, limit: 0 }, beacons: { used: 1, limit: 0 } }
    });
    const bars = Array.from(element.querySelectorAll('[role="progressbar"]'));
    expect(bars.map(bar => bar.getAttribute('aria-valuenow'))).toEqual(['100', '0', '100']);
  });
});
