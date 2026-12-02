import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../environments/environment';
import { ProfileDetails } from '../domain/profile-details';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/profiles/me';

  load() { return this.http.get<ProfileDetails>(this.url); }

  save(profile: Pick<ProfileDetails, 'fullName' | 'phoneNumber'>) {
    return this.http.put<ProfileDetails>(this.url, profile);
  }

  uploadPhoto(file: File) {
    const form = new FormData();
    form.append('image', file);
    return this.http.put<ProfileDetails>(this.url + '/image', form);
  }

  removePhoto() { return this.http.delete<ProfileDetails>(this.url + '/image'); }
}
