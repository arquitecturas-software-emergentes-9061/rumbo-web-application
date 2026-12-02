import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MySubscription } from '../../../domain/model/my-subscription.model';

@Component({
  selector: 'app-subscription-summary',
  imports: [DatePipe, DecimalPipe, RouterLink],
  templateUrl: './my-subscription.component.html',
  styleUrl: './my-subscription.component.css'
})
export class MySubscriptionComponent {
  readonly subscription = input.required<MySubscription>();
  readonly canRenew = input(false);
  readonly usageItems = [
    { key: 'sites', label: 'Sedes' },
    { key: 'floors', label: 'Pisos' },
    { key: 'beacons', label: 'Balizas' }
  ] as const;

  usagePercentage(used: number, limit: number): number {
    return limit > 0 ? Math.min(100, Math.max(0, used / limit * 100)) : used > 0 ? 100 : 0;
  }
}
