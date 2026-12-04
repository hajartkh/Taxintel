import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';

export interface EventDto {
  _id: string;
  title: string;
  category: string;
  startsAt: string;
  endsAt?: string;
  expectedAttendance?: number;
  venue: {
    name: string;
    location: { coordinates: [number, number] };
  };
}

@Injectable({ providedIn: 'root' })
export class EventsService {
  private http = inject(HttpClient);
  getEvents() { return this.http.get<EventDto[]>('/api/events'); }
}