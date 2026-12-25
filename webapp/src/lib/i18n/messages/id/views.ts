import type { Message } from "../../types";
import type { views as en } from "../en/views";

export const views: Record<keyof typeof en, Message> = {
  "views.group.none": "Tanpa {option}",
  "views.group.value": "nilai",
  "views.group.more": "Tampilkan lagi · {shown} dari {count} ditampilkan",
  "views.group.openAsList": "Buka sebagai daftar sendiri →",
  "views.group.count": "{count} grup",
  "views.group.rows": "{count} baris",
  "views.group.truncated": "50 grup terbesar ditampilkan",
  "views.board.noState": "Tanpa status",

  "views.calendar.capped":
    "Menampilkan {shown} pertama dari {total} {noun} di rentang ini. Persempit dengan Filter untuk melihat semuanya.",
  "views.timeline.empty":
    "Tidak ada rentang di bulan ini. Pindah ke bulan lain lewat panah di atas tanggal.",
  "views.board.empty": "Tidak ada apa-apa di sini.",
  "views.board.none": "tidak ada",
  "views.board.tooMany": "{count} terlalu banyak untuk satu kolom. Buka sebagai daftar sendiri →",

  "views.tree.empty": "Belum ada data.",
  "views.tree.capped": "Hanya {count} pertama yang ditampilkan; cari di daftar untuk sisanya.",
  "views.tree.fold": "Tutup {name}",
  "views.tree.unfold": "Buka {name}",
  "views.tree.hidden": "Tersembunyi",
  "views.tree.children": "{count} di dalamnya",
  "views.tree.roots": "{count} di tingkat atas · {total} semuanya",
  "views.tree.found": "{count} yang cocok",
  "views.tree.noMatch": "Tidak ada yang bernama “{search}”.",
  "views.tree.openAll": "Buka semua",
  "views.tree.foldAll": "Tutup semua",

  // The words of the calendar and timeline's own controls (month arrows, view switch, "+3 more").
  "views.schedule.today": "Hari ini",
  "views.schedule.next": "Berikutnya",
  "views.schedule.previous": "Sebelumnya",
  "views.schedule.more": "Lainnya",
  "views.schedule.moreEvents": "+{n} lagi",
  "views.schedule.day": "Hari",
  "views.schedule.week": "Minggu",
  "views.schedule.month": "Bulan",
  "views.schedule.year": "Tahun",
  "views.schedule.allDay": "Sepanjang hari",
  "views.schedule.weekday": "Hari dalam seminggu",
  "views.schedule.timeSlot": "Slot waktu",
  "views.schedule.selectMonth": "Pilih bulan",
  "views.schedule.selectYear": "Pilih tahun",
  "views.schedule.switchToDayView": "Ganti ke tampilan hari",
  "views.schedule.switchToWeekView": "Ganti ke tampilan minggu",
  "views.schedule.switchToMonthView": "Ganti ke tampilan bulan",
  "views.schedule.switchToYearView": "Ganti ke tampilan tahun",
  "views.schedule.viewSelectLabel": "Tampilan kalender",
  "views.schedule.noEvents": "Tidak ada acara",
  "views.schedule.resource": "Sumber daya",
  "views.schedule.resources": "Sumber daya",
  "views.schedule.resourceSlot": "Slot waktu sumber daya",
  "views.schedule.agenda": "Agenda",
};
