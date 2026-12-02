import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { EMPTY, Observable, finalize, shareReplay, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AUTH_PORT } from '../../iam/application/iam.ports';
import { ProfileDetails } from '../domain/profile-details';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/profiles/me';
  private readonly auth = inject(AUTH_PORT);
  private readonly avatar = signal<{ userId: string; url: string | null } | null>(null);
  private pendingLoad?: { userId: string | null; request: Observable<ProfileDetails> };

  readonly avatarUrl = computed(() => {
    const avatar = this.avatar();
    return avatar?.userId === this.auth.currentUserId?.() ? avatar?.url ?? null : null;
  });

  load(): Observable<ProfileDetails> {
    const userId = this.auth.currentUserId?.() ?? null;
    if (this.pendingLoad?.userId === userId) return this.pendingLoad.request;

    const request = this.http.get<ProfileDetails>(this.url).pipe(
      tap(this.rememberAvatar()),
      finalize(() => {
        if (this.pendingLoad?.request === request) this.pendingLoad = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.pendingLoad = { userId, request };
    return request;
  }

  loadAvatar(): Observable<ProfileDetails> {
    const userId = this.auth.currentUserId?.();
    return userId && this.avatar()?.userId !== userId ? this.load() : EMPTY;
  }

  save(profile: Pick<ProfileDetails, 'fullName' | 'phoneNumber'>) {
    return this.http.put<ProfileDetails>(this.url, profile).pipe(tap(this.rememberAvatar()));
  }

  uploadPhoto(file: File) {
    const form = new FormData();
    form.append('image', file);
    return this.http.put<ProfileDetails>(this.url + '/image', form).pipe(tap(this.rememberAvatar()));
  }

  removePhoto() { return this.http.delete<ProfileDetails>(this.url + '/image').pipe(tap(this.rememberAvatar())); }

  private rememberAvatar(): (profile: ProfileDetails) => void {
    const userId = this.auth.currentUserId?.();
    return profile => {
      if (userId && this.auth.currentUserId() === userId) {
        this.avatar.set({ userId, url: profile.imageUrl ?? null });
      }
    };
  }
}
