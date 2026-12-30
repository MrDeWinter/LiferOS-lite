package app.liferos.relay.ui

import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.style.layers.CircleLayer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import kotlin.math.cos

/**
 * A route on a map: MapLibre (BSD-2-Clause) drawing OpenFreeMap's free tiles (no key, no
 * account; © OpenStreetMap contributors, shown on the map), with the route as a line, where it began and ended, and
 * the person's position while recording (`follow`). Nothing runs while no map is on screen. Where MapLibre can't run
 * (the screenshot tests on the computer) the route is drawn on its own, without the map under it.
 */
@Composable
fun RouteMap(route: List<Pair<Double, Double>>, modifier: Modifier = Modifier, position: Pair<Double, Double>? = null, follow: Boolean = false, interactive: Boolean = true) {
    val c = Lifer.colors
    val native = remember { !Build.FINGERPRINT.contains("robolectric", ignoreCase = true) && runCatching { Class.forName("org.maplibre.android.maps.MapView") }.isSuccess }
    if (!native) {
        RouteShape(route, modifier.background(c.fill), position)
        return
    }
    val context = LocalContext.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var styled by remember { mutableStateOf<Style?>(null) }
    var failed by remember { mutableStateOf(false) }
    val styleUrl = if (c.dark) "https://tiles.openfreemap.org/styles/dark" else "https://tiles.openfreemap.org/styles/positron"
    val view = remember {
        runCatching {
            MapLibre.getInstance(context.applicationContext)
            MapView(context).apply { onCreate(null) }
        }.onFailure { failed = true }.getOrNull()
    }
    if (failed || view == null) {
        RouteShape(route, modifier.background(c.fill), position)
        return
    }
    DisposableEffect(lifecycle, view) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> view.onStart()
                Lifecycle.Event.ON_RESUME -> view.onResume()
                Lifecycle.Event.ON_PAUSE -> view.onPause()
                Lifecycle.Event.ON_STOP -> view.onStop()
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) view.onStart()
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) view.onResume()
        onDispose {
            lifecycle.removeObserver(observer)
            runCatching {
                view.onPause()
                view.onStop()
                view.onDestroy()
            }
        }
    }
    val line = c.vitality.toArgb()
    val ends = c.knowledge.toArgb()
    LaunchedEffect(view, styleUrl) {
        view.getMapAsync { m ->
            map = m
            m.uiSettings.isRotateGesturesEnabled = false
            m.uiSettings.isTiltGesturesEnabled = false
            if (!interactive) m.uiSettings.setAllGesturesEnabled(false)
            m.setStyle(Style.Builder().fromUri(styleUrl)) { style ->
                style.addSource(GeoJsonSource("route"))
                style.addSource(GeoJsonSource("ends"))
                style.addSource(GeoJsonSource("here"))
                style.addLayer(LineLayer("route-casing", "route").withProperties(PropertyFactory.lineColor(if (c.dark) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()), PropertyFactory.lineWidth(7f), PropertyFactory.lineCap(Property.LINE_CAP_ROUND), PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)))
                style.addLayer(LineLayer("route-line", "route").withProperties(PropertyFactory.lineColor(line), PropertyFactory.lineWidth(4f), PropertyFactory.lineCap(Property.LINE_CAP_ROUND), PropertyFactory.lineJoin(Property.LINE_JOIN_ROUND)))
                style.addLayer(CircleLayer("ends-dot", "ends").withProperties(PropertyFactory.circleRadius(5f), PropertyFactory.circleColor(ends), PropertyFactory.circleStrokeColor(0xFFFFFFFF.toInt()), PropertyFactory.circleStrokeWidth(2f)))
                style.addLayer(CircleLayer("here-dot", "here").withProperties(PropertyFactory.circleRadius(7f), PropertyFactory.circleColor(ends), PropertyFactory.circleStrokeColor(0xFFFFFFFF.toInt()), PropertyFactory.circleStrokeWidth(3f)))
                styled = style
            }
        }
    }
    // The route, its ends and where the person is, whenever they change; the camera shows the whole route or follows.
    LaunchedEffect(styled, route, position) {
        val style = styled ?: return@LaunchedEffect
        val m = map ?: return@LaunchedEffect
        runCatching {
            (style.getSource("route") as? GeoJsonSource)?.setGeoJson(
                FeatureCollection.fromFeatures(if (route.size >= 2) listOf(Feature.fromGeometry(LineString.fromLngLats(route.map { (lat, lng) -> Point.fromLngLat(lng, lat) }))) else emptyList()),
            )
            val endPoints = if (route.isNotEmpty() && position == null) listOf(route.first(), route.last()) else route.take(1)
            (style.getSource("ends") as? GeoJsonSource)?.setGeoJson(FeatureCollection.fromFeatures(endPoints.map { (lat, lng) -> Feature.fromGeometry(Point.fromLngLat(lng, lat)) }))
            (style.getSource("here") as? GeoJsonSource)?.setGeoJson(FeatureCollection.fromFeatures(listOfNotNull(position?.let { (lat, lng) -> Feature.fromGeometry(Point.fromLngLat(lng, lat)) })))
            if (follow && position != null) m.moveCamera(CameraUpdateFactory.newLatLngZoom(LatLng(position.first, position.second), 16.0))
            else if (route.size >= 2) {
                val bounds = LatLngBounds.Builder().includes(route.map { (lat, lng) -> LatLng(lat, lng) }).build()
                m.moveCamera(CameraUpdateFactory.newLatLngBounds(bounds, 48))
            } else position?.let { (lat, lng) -> m.moveCamera(CameraUpdateFactory.newLatLngZoom(LatLng(lat, lng), 15.0)) }
        }
    }
    AndroidView({ view }, modifier)
}

/** The route's shape on its own (a list's small picture, or where the map can't run), north up, kept in proportion. */
@Composable
fun RouteShape(route: List<Pair<Double, Double>>, modifier: Modifier = Modifier, position: Pair<Double, Double>? = null) {
    val c = Lifer.colors
    Box(modifier, contentAlignment = Alignment.Center) {
        if (route.size < 2) {
            Text(if (position != null) "Waiting for the first metres…" else "No route", style = Lifer.type.footnote, color = c.secondary, modifier = Modifier.padding(12.dp))
            return@Box
        }
        Canvas(Modifier.fillMaxSize().padding(10.dp)) {
            val lat0 = route.sumOf { it.first } / route.size
            val k = cos(Math.toRadians(lat0))
            val xs = route.map { it.second * k }
            val ys = route.map { it.first }
            val minX = xs.min()
            val maxX = xs.max()
            val minY = ys.min()
            val maxY = ys.max()
            val span = maxOf(maxX - minX, maxY - minY).coerceAtLeast(1e-9)
            val scale = minOf(size.width, size.height) / span
            val ox = (size.width - (maxX - minX) * scale) / 2
            val oy = (size.height - (maxY - minY) * scale) / 2
            val at = { i: Int -> Offset((ox + (xs[i] - minX) * scale).toFloat(), (size.height - oy - (ys[i] - minY) * scale).toFloat()) }
            val path = Path().apply {
                moveTo(at(0).x, at(0).y)
                for (i in 1 until route.size) lineTo(at(i).x, at(i).y)
            }
            drawPath(path, c.vitality, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            drawCircle(c.card, 5.dp.toPx(), at(0))
            drawCircle(c.knowledge, 4.dp.toPx(), at(0))
            drawCircle(c.card, 5.dp.toPx(), at(route.lastIndex))
            drawCircle(c.knowledge, 4.dp.toPx(), at(route.lastIndex))
        }
    }
}
