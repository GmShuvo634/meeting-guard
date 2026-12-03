"use client";

import { useState, useSyncExternalStore } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CalendarIcon, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface DateTimePickerProps {
  id?: string;
  name?: string;
  value: Date | null;
  onChange: (date: Date) => void;
  placeholder?: string;
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function formatDisplay(d: Date): string {
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function getMonthGrid(year: number, month: number): { date: Date; inMonth: boolean }[] {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();

  const cells: { date: Date; inMonth: boolean }[] = [];
  for (let i = firstDay - 1; i >= 0; i--) {
    cells.push({ date: new Date(year, month - 1, prevDays - i), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ date: new Date(year, month, day), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const nextDay = cells.length - (firstDay + daysInMonth) + 1;
    cells.push({ date: new Date(year, month + 1, nextDay), inMonth: false });
  }
  return cells;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

const subscribe = () => () => {};

export function DateTimePicker({ id, name, value, onChange, placeholder = "Pick date & time" }: DateTimePickerProps) {
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const [open, setOpen] = useState(false);
  const base = value ?? new Date();
  const [viewYear, setViewYear] = useState(base.getFullYear());
  const [viewMonth, setViewMonth] = useState(base.getMonth());

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen && value) {
      setViewYear(value.getFullYear());
      setViewMonth(value.getMonth());
    }
    setOpen(nextOpen);
  }

  const cells = getMonthGrid(viewYear, viewMonth);
  const today = new Date();
  const hours24 = value?.getHours() ?? 9;
  const minutes = value?.getMinutes() ?? 0;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function selectDay(day: Date) {
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours24, minutes, 0, 0);
    onChange(next);
    setViewYear(day.getFullYear());
    setViewMonth(day.getMonth());
  }

  function updateTime(newHour12: number, newMinute: number, newPeriod: "AM" | "PM") {
    const d = value ? new Date(value) : new Date(viewYear, viewMonth, today.getDate());
    let h24 = newHour12 % 12;
    if (newPeriod === "PM") h24 += 12;
    d.setHours(h24, newMinute, 0, 0);
    onChange(d);
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={value ? value.toISOString() : ""} />}
      <Popover.Root open={open} onOpenChange={handleOpenChange}>
        <Popover.Trigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            className={cn("w-full justify-start text-left font-normal", (!mounted || !value) && "text-muted-foreground")}
          >
            <CalendarIcon className="mr-2 size-4 shrink-0 opacity-70" />
            <span className="truncate">{mounted && value ? formatDisplay(value) : placeholder}</span>
          </Button>
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Content
            align="start"
            sideOffset={6}
            className="z-50 w-72 rounded-md border bg-card p-3 text-popover-foreground shadow-md outline-none"
          >
            <div className="mb-2 flex items-center justify-between">
              <Button type="button" variant="ghost" size="icon" className="size-7" onClick={prevMonth} aria-label="Previous month">
                <ChevronLeft className="size-4" />
              </Button>
              <span className="text-sm font-medium">
                {MONTHS[viewMonth]} {viewYear}
              </span>
              <Button type="button" variant="ghost" size="icon" className="size-7" onClick={nextMonth} aria-label="Next month">
                <ChevronRight className="size-4" />
              </Button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1 font-medium">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {cells.map(({ date, inMonth }) => {
                const selected = value ? isSameDay(date, value) : false;
                const isToday = isSameDay(date, today);
                return (
                  <button
                    key={date.toISOString()}
                    type="button"
                    onClick={() => selectDay(date)}
                    className={cn(
                      "flex h-8 w-full items-center justify-center rounded-md text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
                      !inMonth && "text-muted-foreground/45",
                      isToday && !selected && "border border-primary/40 font-semibold",
                      selected && "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground",
                    )}
                  >
                    {date.getDate()}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center gap-2 border-t pt-3">
              <Clock className="size-4 shrink-0 text-muted-foreground" />
              <select
                aria-label="Hour"
                value={hours12}
                onChange={(e) => updateTime(Number(e.target.value), minutes, period)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, "0")}
                  </option>
                ))}
              </select>
              <span className="text-xs text-muted-foreground">:</span>
              <select
                aria-label="Minute"
                value={minutes}
                onChange={(e) => updateTime(hours12, Number(e.target.value), period)}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                {Array.from({ length: 60 }, (_, m) => m).map((m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, "0")}
                  </option>
                ))}
              </select>
              <select
                aria-label="AM or PM"
                value={period}
                onChange={(e) => updateTime(hours12, minutes, e.target.value as "AM" | "PM")}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              >
                <option value="AM">AM</option>
                <option value="PM">PM</option>
              </select>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
