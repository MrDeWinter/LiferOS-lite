package app.liferos.relay

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * LiferOS run by the phone itself, for when the computer is off or out of reach: LiferCompanion's page of the LiferOS
 * website (companion.html, src/companionMain.tsx), kept in a view nobody sees, signed in to the person's online
 * account. It answers the same questions the person's LiferOS window on the computer answers
 * (src/components/phone/CompanionHost.tsx, the same answers.ts), against the online account, so Today, the Temple,
 * the Workspace, the CRM, Mail and people chat work with the computer off. What only the computer has (agents,
 * WhatsApp, a focus session) still needs it.
 *
 * Since 2026-12-10 it answers first for everything that lives online (Link.ask), so it opens as the app comes on
 * screen. It's open only while it's needed (measured 2026-11-18: the whole website kept open all day took about a
 * quarter of a processor core and 630 MB with the screen off): when the computer can't be reached it stays open, so
 * chat and requests reach the phone at once; while the computer answers it closes after [IDLE_MS] without questions;
 * the news check (NewsJob) opens it for half a minute now and then. A phone with no computer keeps it open while the
 * app runs, and LiferCompanion's own page holds it open while its card shows (sign-in, mailboxes).
 *
 * The page talks back through LiferCompanionNative: whether it's signed in, and each answer. It's only ever the
 * website's own address (store.website); links elsewhere don't open in it.
 */
object OnlineRunner {
    sealed interface State {
        /** No website address yet. */
        data object Off : State
        /** Not open now: it opens when the computer can't be reached (or the phone has none). */
        data object Closed : State
        data object Loading : State
        /** The website is open but nobody is signed in on it (the sign-in screen shows it). */
        data object SignedOut : State
        /** The website has no online project set up (its Netlify settings). */
        data object Unconfigured : State
        /** Signed in; [keys] is how the person's keys in their account are on this phone ("locked": offer to open them). */
        data class Ready(val personId: String, val name: String, val keys: String = "") : State
        data class Failed(val reason: String) : State
    }

    /** How long it stays open without a question once the computer answers again. */
    private const val IDLE_MS = 3 * 60_000L

    /** LiferCompanion's own page of the website; a website from before it had one answers 404, and then "/" opens. */
    private const val PAGE = "companion.html"

    private val main = Handler(Looper.getMainLooper())
    private val pending = ConcurrentHashMap<String, CompletableFuture<String>>()
    private val _state = MutableStateFlow<State>(State.Off)
    val state: StateFlow<State> = _state

    @Volatile private var web: WebView? = null
    @Volatile private var loadedFrom: String? = null
    private var context: MutableContextWrapper? = null
    @Volatile private var appContext: Context? = null
    @Volatile private var store: Store? = null

    /** When it was last asked something, or opened (elapsed time, so a clock change doesn't matter). */
    @Volatile private var lastUsed = 0L
    /** Screens holding it open (LiferCompanion's own page). */
    @Volatile private var holds = 0
    /** The website said nobody is signed in, or it isn't set up: nothing to open it for until that changes. */
    @Volatile private var cannotAnswer = false

    val ready: Boolean get() = _state.value is State.Ready

    /** The page's way back to the app. */
    private object Native {
        @JavascriptInterface
        fun state(json: String) {
            val said = runCatching { JSONObject(json) }.getOrNull() ?: return
            _state.value = when (said.optString("state")) {
                "ready" -> said.optJSONObject("person")?.let { State.Ready(it.optString("id"), it.optString("name"), said.optString("keys")) } ?: State.Loading
                "signed-out" -> State.SignedOut
                "unconfigured" -> State.Unconfigured
                else -> State.Loading
            }
            cannotAnswer = _state.value is State.SignedOut || _state.value is State.Unconfigured
            // Kept, so a phone with no computer opens on its tabs next time (Store.linked).
            when (val s = _state.value) {
                is State.Ready -> store?.onlineAccount = s.name.ifBlank { s.personId }
                State.SignedOut -> store?.onlineAccount = null
                else -> Unit
            }
            if (_state.value is State.Ready) store?.let(::handOverWaiting)
        }

        @JavascriptInterface
        fun answered(id: String, json: String) {
            pending.remove(id)?.complete(json)
        }

        /**
         * What's new (a mission, a message from someone, an invitation, a request waiting for the person), as the
         * computer's relay hands it: shown whether or not the computer is on, since the online account is where it
         * happened; the phone shows each once, whichever told it first (ChatNotes.show).
         */
        @JavascriptInterface
        fun notes(json: String) {
            val notes = runCatching { org.json.JSONArray(json) }.getOrNull() ?: return
            val appContext = context?.applicationContext ?: return
            runCatching { ChatNotes.show(appContext, notes) }
        }
    }

    /** Knows the app and its store (from RelayApp), without opening anything. */
    fun init(appContext: Context, store: Store) {
        this.appContext = appContext.applicationContext
        this.store = store
        if (store.website.isBlank()) _state.value = State.Off
        else if (web == null) _state.value = State.Closed
    }

    /** Opens the website (again, if its address changed). Call from anywhere; the view lives on the main thread. */
    fun start(appContext: Context, store: Store) {
        init(appContext, store)
        val website = store.website
        if (website.isBlank()) {
            _state.value = State.Off
            return
        }
        lastUsed = SystemClock.elapsedRealtime()
        main.post {
            if (web != null && loadedFrom == website) return@post
            open(appContext.applicationContext, website)
        }
    }

    /** Opens it if it isn't open, with what init gave it. */
    private fun ensureOpen() {
        val context = appContext ?: return
        val store = store ?: return
        if (web == null || loadedFrom != store.website) start(context, store) else lastUsed = SystemClock.elapsedRealtime()
    }

    /**
     * Whether the phone's own LiferOS could answer: it has a website, and that website didn't say nobody is signed in
     * (a page that isn't open yet may well be signed in: its sign-in is kept in the view's storage).
     */
    fun canAnswer(store: Store): Boolean = store.website.isNotBlank() && !cannotAnswer

    /** Whether it's open and signed in, opening it and waiting up to [timeoutMs] if it isn't. Off the main thread. */
    fun awaitReady(timeoutMs: Long): Boolean {
        if (ready) return true
        if (Looper.myLooper() == Looper.getMainLooper()) return false
        ensureOpen()
        val until = SystemClock.elapsedRealtime() + timeoutMs
        while (SystemClock.elapsedRealtime() < until) {
            when (_state.value) {
                is State.Ready -> return true
                State.SignedOut, State.Unconfigured, State.Off, is State.Failed -> return false
                else -> Thread.sleep(100)
            }
        }
        return ready
    }

    /** awaitReady for coroutines (the connection's round). */
    suspend fun whenReady(timeoutMs: Long): Boolean {
        if (ready) return true
        if (!(store?.let(::canAnswer) ?: false)) return false
        ensureOpen()
        val settled = withTimeoutOrNull(timeoutMs) { state.first { it !is State.Loading && it !is State.Closed } }
        return settled is State.Ready
    }

    /**
     * After a round in which the computer answered: closes the phone's own LiferOS once nothing has asked it anything
     * for [IDLE_MS] and no screen holds it. A phone with no computer keeps it.
     */
    fun closeIfIdle(store: Store) {
        if (web == null || !store.paired || !store.reachable || holds > 0) return
        if (SystemClock.elapsedRealtime() - lastUsed < IDLE_MS) return
        main.post {
            if (holds > 0 || !store.reachable || SystemClock.elapsedRealtime() - lastUsed < IDLE_MS) return@post
            close()
        }
    }

    /** Opened by the news check (NewsJob) alone, and nothing has asked it anything since. */
    @Volatile private var openedForCheck = false

    /**
     * The news check (NewsJob): opens it if it isn't open, so what came while nothing was open is told (each host tells
     * what's waiting when it first looks). Answers whether it was already open.
     */
    fun openForCheck(appContext: Context, store: Store): Boolean {
        if (web != null && loadedFrom == store.website) return true
        openedForCheck = true
        start(appContext, store)
        return false
    }

    /** The news check asked something itself (TextReports): what it opened is still only open for it. */
    fun stillForCheck() {
        if (web != null) openedForCheck = true
    }

    /** The news check is over: what it opened closes again, unless the app came on screen or something used it. */
    fun closeAfterCheck() {
        main.post {
            if (!openedForCheck || holds > 0 || MainActivity.shown) return@post
            openedForCheck = false
            close()
        }
    }

    /** A screen showing it (its sign-in, its mailboxes): open while held. */
    fun hold(appContext: Context, store: Store) {
        holds += 1
        start(appContext, store)
    }

    fun release() {
        holds = (holds - 1).coerceAtLeast(0)
        lastUsed = SystemClock.elapsedRealtime()
    }

    /** Closes the view, freeing its page and the process drawing it. Main thread. */
    private fun close() {
        val view = web ?: return
        web = null
        loadedFrom = null
        openedForCheck = false
        (view.parent as? android.view.ViewGroup)?.removeView(view)
        view.destroy()
        pending.values.forEach { it.complete("{\"ok\":false,\"code\":\"closed\",\"error\":\"LiferOS on this phone closed.\"}") }
        pending.clear()
        _state.value = if (store?.website.isNullOrBlank()) State.Off else State.Closed
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(appContext: Context, website: String) {
        web?.let { old ->
            (old.parent as? android.view.ViewGroup)?.removeView(old)
            old.destroy()
        }
        // Only in a build made to look inside it from a computer (app/build.gradle.kts, relayWebDebug); never in one offered to phones.
        if (BuildConfig.WEB_DEBUG) WebView.setWebContentsDebuggingEnabled(true)
        val wrapper = MutableContextWrapper(appContext)
        context = wrapper
        val view = WebView(wrapper)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true // the online sign-in and the page's own stores
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
        }
        val base = website.trimEnd('/')
        val origin = runCatching { android.net.Uri.parse(website).let { "${it.scheme}://${it.authority}" } }.getOrDefault(website)
        view.webViewClient = object : WebViewClient() {
            // Only the website itself: anything else (a link in a page) isn't opened here.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = !request.url.toString().startsWith(origin)

            // Which page opened (its path only), in the phone's own log: whether a website has LiferCompanion's page.
            override fun onPageFinished(view: WebView, url: String?) {
                android.util.Log.i(Updater.TAG, "LiferOS on this phone opened ${url?.let { android.net.Uri.parse(it).path } ?: "?"}")
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: android.webkit.WebResourceError) {
                if (request.isForMainFrame) _state.value = State.Failed(error.description?.toString() ?: "The website didn’t open.")
            }

            // Android ended the process drawing it (the phone was short of memory): the page is let go, and opens
            // again with the next question. An app that doesn't take this in is closed with it.
            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                android.util.Log.w(Updater.TAG, "LiferOS on this phone was closed by Android (${if (detail.didCrash()) "it stopped" else "memory"})")
                if (web === view) close() else {
                    (view.parent as? android.view.ViewGroup)?.removeView(view)
                    view.destroy()
                }
                return true
            }

            // A website from before LiferCompanion had its own page: the whole of LiferOS answers instead, as before.
            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
                if (request.isForMainFrame && response.statusCode == 404 && request.url.path?.endsWith(PAGE) == true) view.loadUrl("$base/")
            }
        }
        view.addJavascriptInterface(Native, "LiferCompanionNative")
        _state.value = State.Loading
        view.loadUrl("$base/$PAGE")
        web = view
        loadedFrom = website
        lastUsed = SystemClock.elapsedRealtime()
    }

    /** Opens it again (after the address changed, or to try once more). */
    fun reload(appContext: Context, store: Store) {
        cannotAnswer = false
        main.post {
            loadedFrom = null
            init(appContext, store)
            if (store.website.isBlank()) {
                _state.value = State.Off
                return@post
            }
            open(appContext.applicationContext, store.website)
        }
    }

    /** The view itself, to show its sign-in screen inside an activity (and back to the app's context after). */
    fun viewFor(activity: Context): WebView? {
        context?.baseContext = activity
        return web
    }

    /** The sign-in screen closed: the view leaves the activity and goes back to the app's own context. */
    fun released(appContext: Context) {
        web?.let { (it.parent as? android.view.ViewGroup)?.removeView(it) }
        context?.baseContext = appContext.applicationContext
    }

    /**
     * Mailboxes the person sent this phone from the computer (Settings → Phone → Send my mailboxes): given to the
     * phone's own LiferOS, which keeps them as the person's mailboxes on this phone. Until it's signed in they wait,
     * sealed by Android's key store.
     */
    fun giveMailboxes(store: Store, list: org.json.JSONArray) {
        if (!ready || web == null) {
            store.waitingMailboxes = list
            return
        }
        main.post { web?.evaluateJavascript("window.__liferosCompanion && window.__liferosCompanion.putMailboxes($list)", null) }
        store.waitingMailboxes = null
    }

    /** What waited for it to be signed in (mailboxes from the computer), handed over once it is. */
    private fun handOverWaiting(store: Store) {
        store.waitingMailboxes?.let { giveMailboxes(store, it) }
    }

    /**
     * Asks the phone's own LiferOS, as LiferOS on the computer would be asked: answers what it said, or throws Refused
     * with its words. Opens it first when it isn't open (waiting up to 15 s for it to be ready). Throws Unreachable
     * when it can't be (not signed in, no website). Off the main thread.
     */
    fun ask(store: Store, area: String, op: String, args: JSONObject, timeoutMs: Long): JSONObject? {
        lastUsed = SystemClock.elapsedRealtime()
        openedForCheck = false
        if (!ready && !awaitReady(minOf(timeoutMs, 15_000L))) throw Unreachable("LiferOS on this phone isn’t signed in.")
        val view = web ?: throw Unreachable("LiferOS on this phone isn’t open.")
        val id = UUID.randomUUID().toString()
        val access = store.access ?: JSONObject()
        val job = JSONObject()
            .put("id", id)
            .put("area", area)
            .put("op", op)
            .put("args", args)
            .put("device", JSONObject().put("id", store.device ?: "phone").put("name", android.os.Build.MODEL).put("access", access.also { a -> for (k in listOf("temple", "workspace", "crm", "mail", "chat", "notifications", "games")) if (!a.has(k)) a.put(k, true) }))
            .put("at", java.time.Instant.now().toString())
        val answer = CompletableFuture<String>()
        pending[id] = answer
        main.post {
            view.evaluateJavascript("window.__liferosCompanion ? window.__liferosCompanion.ask(${JSONObject.quote(id)}, $job) : LiferCompanionNative.answered(${JSONObject.quote(id)}, '{\"ok\":false,\"code\":\"closed\",\"error\":\"LiferOS on this phone is still opening.\"}')", null)
        }
        val text = try {
            answer.get(timeoutMs, TimeUnit.MILLISECONDS)
        } catch (e: TimeoutException) {
            throw Unreachable("LiferOS on this phone took too long.")
        } finally {
            pending.remove(id)
            lastUsed = SystemClock.elapsedRealtime()
        }
        val reply = JSONObject(text)
        if (!reply.optBoolean("ok")) throw Refused(reply.optString("error").ifBlank { "LiferOS couldn’t do that." }, reply.optString("code"))
        return reply.optJSONObject("answer")
    }
}
