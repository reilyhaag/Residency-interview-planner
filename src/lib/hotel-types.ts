// Shared by the server (search) and the browser (hotel cards).
export type HotelOption = {
  id: string;
  /** "own": no hotel needed, staying with family or friends (costs nothing). */
  provider: "google" | "sample" | "own";
  name: string;
  lat: number | null;
  lng: number | null;
  /** Miles from where the interview is. */
  miles: number | null;
  nightly: number | null; // USD, lowest rate per night
  total: number | null; // USD for the whole stay, when given
  stars: number | null;
  rating: number | null; // out of 5
  reviews: number | null;
  link: string | null; // the hotel's or Google's booking page
  image: string | null;
  amenities: string[];
};

export type HotelSearchResult = { hotels: HotelOption[]; sample: boolean; searchUrl: string };

export function hotelSearchUrl(q: string, checkIn: string, checkOut: string) {
  return `https://www.google.com/travel/hotels?q=${encodeURIComponent(q)}&dates=${checkIn},${checkOut}`;
}
