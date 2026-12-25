import type { Message } from "../../types";
import type { actions as en } from "../en/actions";

export const actions: Record<keyof typeof en, Message> = {
  "actions.delete.oneTitle": "Hapus {noun}?",
  "actions.delete.oneBody": '"{title}" akan dipindahkan ke Sampah.',
  "actions.delete.oneDone": "{noun} dihapus",
  "actions.delete.manyTitle": "Hapus {count} {noun}?",
  "actions.delete.manyBody": "{count} data terpilih akan dipindahkan ke Sampah.",
  "actions.delete.manyDone": "{count} {noun} dihapus",
  "actions.delete.failed": "Gagal menghapus",

  "actions.restore.oneDone": "{noun} dipulihkan",
  "actions.restore.manyDone": "{count} {noun} dipulihkan",
  "actions.restore.failed": "Gagal memulihkan",

  "actions.purge.confirm": "Hapus permanen",
  "actions.purge.oneTitle": "Hapus permanen {noun}?",
  "actions.purge.oneBody": '"{title}" akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.',
  "actions.purge.oneDone": "{noun} dihapus permanen",
  "actions.purge.manyTitle": "Hapus permanen {count} {noun}?",
  "actions.purge.manyBody":
    "{count} data akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.",
  "actions.purge.manyDone": "{count} {noun} dihapus permanen",

  "actions.restoreAll.title": "Pulihkan semua {plural}?",
  "actions.restoreAll.body": "Semua data di Sampah akan dipulihkan.",
  "actions.restoreAll.confirm": "Pulihkan semua",
  "actions.restoreAll.done": "Semua {plural} dipulihkan",

  "actions.emptyTrash.title": "Kosongkan Sampah {noun}?",
  "actions.emptyTrash.body":
    "Semua data di Sampah akan dihapus permanen. Tindakan ini tidak bisa dibatalkan.",
  "actions.emptyTrash.confirm": "Kosongkan Sampah",
  "actions.emptyTrash.done": "Sampah dikosongkan",
  "actions.emptyTrash.failed": "Gagal mengosongkan Sampah",

  "actions.selection.label": "Aksi untuk data terpilih",
  "actions.selection.count": "{count} dipilih",
  "actions.selection.restore": "Pulihkan yang dipilih",
  "actions.selection.edit": "Ubah yang dipilih",
  "actions.selection.delete": "Hapus yang dipilih",
  "actions.selection.clear": "Batalkan pilihan",
  "actions.selection.pick": "Ketuk baris untuk memilih",

  "actions.record.deleteTitle": "Hapus {name}?",
  "actions.record.deleteBody":
    "Data ini dipindah ke Sampah dan hilang untuk semua orang. Data lain yang merujuk ke sini tidak menemukannya sampai dipulihkan.",
  "actions.record.keep": "Jangan hapus",
  "actions.record.deleted": "{name} dihapus",
  "actions.record.deleteFailed": "Gagal menghapus",
  "actions.record.duplicated": "{name} diduplikasi",
  "actions.record.duplicateFailed": "Gagal menduplikasi",

  "actions.inline.updated": "{fields} diperbarui",
  "actions.inline.updatedCleared": "{fields} diperbarui — {cleared} dikosongkan",
  "actions.inline.cleared": "{fields} dikosongkan",
  "actions.inline.failed": "Perubahan itu gagal disimpan",

  "actions.undo": "Urungkan",
  "actions.undo.revert": "Kembalikan",
  "actions.undo.done": "{fields} dikembalikan",
  "actions.undo.expired": "Perubahan itu sudah lebih dari satu jam dan tidak bisa diurungkan lagi",
  "actions.undo.required":
    "{fields} kosong sebelum perubahan ini, dan data tidak bisa disimpan tanpa nilainya",
  "actions.undo.unreadable": "Data tidak bisa dibaca",
  "actions.undo.refusedTitle": "Tidak bisa mengurungkan {fields}",
  "actions.undo.gotIt": "Mengerti",
  "actions.undo.youChanged": "Kamu mengubah {fields} {when}.",
  "actions.undo.writtenAgainBy": "Data ini diubah lagi {when} oleh {by} ({at}).",
  "actions.undo.writtenAgainAt": "Data ini diubah lagi {when} ({at}).",
  "actions.undo.writtenAgain": "Data ini sudah diubah lagi sejak itu.",
  "actions.undo.nothingWritten":
    "Mengembalikan nilaimu akan membatalkan perubahan yang lebih baru itu, bukan perubahanmu, jadi tidak ada yang disimpan.",
  "actions.undo.changeIt":
    "Data di layar menunjukkan isinya sekarang. Jika nilai yang lebih baru juga salah, ubah dengan cara biasa, agar keputusanmu yang tercatat.",

  "actions.run.notDone": "Tidak berhasil",
  "actions.run.doneSentence": "Selesai.",
  "actions.run.failed": "Tindakan ini tidak bisa dijalankan.",
  "actions.run.lost": "Mungkin sudah dijalankan",
  "actions.run.lostCheck": "Jawaban tidak sampai, jadi periksa dulu datanya sebelum mengulang.",
  "actions.run.inFlight": "Tunggu sebentar, lalu coba lagi. Tidak akan dijalankan dua kali.",
  "actions.run.stillRunning": "Masih diproses",
  "actions.run.keyReused":
    "Ini sudah pernah dikirim dengan isian berbeda. Periksa datanya sebelum mengirim lagi.",
  "actions.run.already": "Ini sudah dijalankan sebelumnya",
  "actions.run.reason": "Alasan",
  "actions.run.reasonRequired": "Wajib. Dikirim bersama tindakan ini.",
  "actions.run.reasonOptional": "Opsional. Dikirim bersama tindakan ini.",
  "actions.run.keep": "Biarkan seperti ini",
  "actions.run.typeToConfirm": 'Ketik "{phrase}" untuk konfirmasi',
  "actions.run.reasonPresets": "Alasan umum",
  "actions.run.opensOnce": "Bisa dijalankan setelah {noun} ini berstatus {state}.",
  "actions.brief.whatItDoes": "Yang akan terjadi",

  "actions.verb.refused": "Server menolaknya",
  "actions.verb.refusedBody": "Server menolaknya.",
  "actions.verb.findOne": "Ketik untuk mencari",
  "actions.verb.findPerson": "Ketik nama atau nomor",
  "actions.verb.searching": "Mencari…",
  "actions.verb.loadFailed": "Gagal memuat daftar",
  "actions.verb.nothingFound": "Tidak ada yang cocok",

  "actions.bulk.applyTo": "Terapkan ke {count}",
  "actions.bulk.nothing": "Tidak ada yang diubah",
  "actions.bulk.changeSkip": "Ubah {count}, lewati {skip}",
  "actions.bulk.change": "Ubah {count}",
  "actions.bulk.done": "{count} selesai.",
  "actions.bulk.failed": "{count} ditolak.",
  "actions.bulk.skipped": "{count} dilewati.",
  "actions.bulk.reaches": "Berlaku untuk {count} dari {total} yang dipilih.",
  "actions.bulk.skipNote": "{count} akan dilewati: statusnya tidak sesuai untuk aksi ini.",
  "actions.bulk.none": "Tidak ada yang dipilih yang bisa diproses.",
  "actions.bulk.progress": "Memproses… {done} dari {total}",
  "actions.bulk.refusedFor": "Tidak berhasil untuk:",
  "actions.selection.more": "Aksi lainnya",

  "actions.error.noBatch": "{noun} tidak mendukung operasi massal.",
  "actions.error.noTrash": "{noun} tidak mendukung sampah dan pemulihan.",
};
