export type TripStatus = "ACTIVE" | "COMPLETED" | "CANCELLED";

export type HomeCollectionTrip = {
  id: string;
  tenantId: string;
  orderId: string;
  phlebotomistUserId: string;
  status: TripStatus;
  destinationAddress: string | null;
  destinationLat: number | null;
  destinationLng: number | null;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: string | null;
  startedAt: string;
  completedAt: string | null;
  /** Present on the active-trip list so a lab can see which collector is out. */
  phlebotomistName?: string | null;
  orderNumber?: string | null;
  patientName?: string | null;
  /** True when the collector has not sent a location in the last 3 minutes. */
  locationStale?: boolean;
};

export type PublicTrackPayload = {
  bookingId: string;
  orderNumber: string;
  patientName: string;
  status: TripStatus;
  phlebotomistLat: number | null;
  phlebotomistLng: number | null;
  destinationLat: number | null;
  destinationLng: number | null;
  destinationAddress: string | null;
  lastLocationAt: string | null;
  etaMinutes: number | null;
  distanceKm: number | null;
};

export type LocationUpdatePayload = {
  tripId: string;
  latitude: number;
  longitude: number;
  recordedAt: string;
  etaMinutes: number | null;
  distanceKm: number | null;
};
