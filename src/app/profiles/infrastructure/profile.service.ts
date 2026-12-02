import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ProfileDetails } from '../domain/profile-details';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/profiles/me';

  load() { return this.http.get<ProfileDetails>(this.url); }

  save(profile: ProfileDetails) { return this.http.put<ProfileDetails>(this.url, profile); }
}
