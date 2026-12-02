"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clearHotel, pickHotel, setHotelStatus } from "@/lib/actions";
import type { HotelOption } from "@/lib/hotel-types";

export function PickHotelButton({ stay, hotel, current }: { stay: { key: string; checkIn: string; checkOut: string }; hotel: HotelOption; current: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      className="rounded-full"
      variant={current ? "secondary" : "default"}
      disabled={pending || current}
      onClick={() =>
        start(async () => {
          try {
            await pickHotel(stay, hotel);
            toast.success("Hotel picked", { description: "Book it on the hotel's site, then mark it booked." });
          } catch {
            toast.error("That didn't save. Please try again.");
          }
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {current ? "Picked" : "Pick"}
    </Button>
  );
}

export function HotelPickControls({ stayKey, booked }: { stayKey: string; booked: boolean }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<void>, msg: string) =>
    start(async () => {
      try {
        await fn();
        toast.success(msg);
      } catch {
        toast.error("That didn't save. Please try again.");
      }
    });
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setHotelStatus(stayKey, booked ? "tentative" : "booked"), booked ? "Marked not booked" : "Marked booked")}>
        {booked ? "Not booked yet" : "I booked it"}
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => clearHotel(stayKey), "Pick removed")}>
        Remove pick
      </Button>
    </div>
  );
}
