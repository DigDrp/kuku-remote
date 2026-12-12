package com.kukuvm.remote

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import app.tauri.plugin.JSObject
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Shared zero-permission system clipboard bridge across `controller`, `agent`, and `full` flavors.
 *
 * - Reads `ClipDescription.getTimestamp()` (API 26+) to obtain the OS-maintained copy timestamp
 *   (`updatedAtMs`) without touching `getPrimaryClip()` when unchanged (avoiding repeated Android 12+
 *   paste toasts while accurately detecting copies made before opening KuKu Remote).
 * - Attaches `OnPrimaryClipChangedListener` once on application context to track monotonic changes.
 */
object KukuClipboardBridge {
    data class Snapshot(
        val text: String,
        val seq: Long,
        val updatedAtMs: Long,
    )

    private val attached = AtomicBoolean(false)
    private val seqCounter = AtomicLong(0L)
    @Volatile private var listenerUpdatedAtMs: Long = 0L
    @Volatile private var cachedKey: Long = -1L
    @Volatile private var cachedText: String = ""

    fun attach(context: Context) {
        if (!attached.compareAndSet(false, true)) return
        val appCtx = context.applicationContext ?: context
        val cm = appCtx.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return
        runCatching {
            cm.addPrimaryClipChangedListener {
                seqCounter.incrementAndGet()
                listenerUpdatedAtMs = System.currentTimeMillis()
            }
        }
    }

    fun readSnapshot(activity: Activity): Snapshot {
        attach(activity)
        val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            ?: return Snapshot(text = cachedText, seq = seqCounter.get(), updatedAtMs = listenerUpdatedAtMs)
        val desc = runCatching { cm.primaryClipDescription }.getOrNull()
        val descTs = (desc?.timestamp ?: 0L).coerceAtLeast(0L)
        val updatedAtMs = if (descTs > 0L) descTs else listenerUpdatedAtMs
        val seq = if (descTs > 0L) descTs else seqCounter.get()

        if (seq > 0L && seq == cachedKey) {
            return Snapshot(text = cachedText, seq = seq, updatedAtMs = updatedAtMs)
        }

        val clip = runCatching { cm.primaryClip }.getOrNull()
        if (clip == null) {
            return Snapshot(text = cachedText, seq = seq, updatedAtMs = updatedAtMs)
        }
        val text = runCatching {
            if (clip.itemCount > 0) {
                clip.getItemAt(0)?.coerceToText(activity)?.toString().orEmpty()
            } else {
                ""
            }
        }.getOrDefault("")
        if (seq > 0L) {
            cachedKey = seq
        }
        cachedText = text
        return Snapshot(text = text, seq = seq, updatedAtMs = updatedAtMs)
    }

    fun writeText(activity: Activity, text: String): Snapshot {
        attach(activity)
        val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val nowMs = System.currentTimeMillis()
        runCatching {
            cm?.setPrimaryClip(ClipData.newPlainText("KuKu Remote", text))
        }
        val descTs = runCatching { cm?.primaryClipDescription?.timestamp ?: 0L }
            .getOrDefault(0L)
            .coerceAtLeast(0L)
        val updatedAtMs = if (descTs > 0L) descTs else nowMs
        val seq = if (descTs > 0L) descTs else seqCounter.incrementAndGet()
        listenerUpdatedAtMs = updatedAtMs
        cachedKey = seq
        cachedText = text
        return Snapshot(text = text, seq = seq, updatedAtMs = updatedAtMs)
    }

    fun snapshotToJs(snap: Snapshot, ok: Boolean? = null): JSObject {
        val ret = JSObject()
        ret.put("text", snap.text)
        ret.put("seq", snap.seq)
        ret.put("updatedAtMs", snap.updatedAtMs)
        if (ok != null) {
            ret.put("ok", ok)
        }
        return ret
    }
}
