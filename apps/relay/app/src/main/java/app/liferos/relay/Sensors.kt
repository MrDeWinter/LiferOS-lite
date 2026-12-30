package app.liferos.relay

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import kotlinx.coroutines.flow.MutableStateFlow
import java.util.UUID

/**
 * Bluetooth sensors for runs, walks and rides: heart-rate straps and watches that send heart
 * rate, running footpods (speed, cadence, distance, and power where they measure it), bike speed and cadence sensors,
 * and power meters, through the standard Bluetooth profiles every such device speaks (Heart Rate 0x180D, Running Speed
 * and Cadence 0x1814, Cycling Speed and Cadence 0x1816, Cycling Power 0x1818). Paired once from the Train view
 * (`scan`), connected while an activity records (`connect`), the latest of each reading kept with its time.
 */
object Sensors {
    private fun uuid(short: String) = UUID.fromString("0000$short-0000-1000-8000-00805f9b34fb")
    val HEART = uuid("180d")
    val RUNNING = uuid("1814")
    val CYCLING = uuid("1816")
    val POWER = uuid("1818")
    private val HEART_RATE = uuid("2a37")
    private val RSC_MEASUREMENT = uuid("2a53")
    private val CSC_MEASUREMENT = uuid("2a5b")
    private val POWER_MEASUREMENT = uuid("2a63")
    private val CCCD = uuid("2902")
    /** A 700×25c wheel's roll-out (m), for bike speed from wheel turns. */
    private const val WHEEL_M = 2.105

    data class Reading(val value: Int, val at: Long)

    @Volatile var heart: Reading? = null
    @Volatile var cadence: Reading? = null
    /** Where cadence came from: footpod or bike. */
    @Volatile var cadenceFrom: String? = null
    @Volatile var power: Reading? = null
    @Volatile var powerFrom: String? = null
    /** Metres a footpod or bike sensor has counted since connecting. */
    @Volatile var distance: Double? = null
    @Volatile var distanceFrom: String? = null

    /** Each paired sensor's state in words, by address. */
    val status = MutableStateFlow<Map<String, String>>(emptyMap())

    private val gatts = mutableMapOf<String, BluetoothGatt>()
    private var footpodStart: Double? = null
    private var lastWheel: Pair<Long, Int>? = null
    private var lastCrank: Pair<Int, Int>? = null
    private var crankChangedAt = 0L

    /** A reading from the last few seconds, or null. */
    fun fresh(r: Reading?, now: Long = System.currentTimeMillis(), within: Long = 5_000) = r?.takeIf { now - it.at <= within }?.value

    fun allowed(context: Context): Boolean = if (Build.VERSION.SDK_INT >= 31) {
        context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED && context.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
    } else context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    /** What Android asks the person for before Bluetooth sensors can be found. */
    fun wanted(): Array<String> = if (Build.VERSION.SDK_INT >= 31) arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT) else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)

    private fun adapter(context: Context) = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    fun on(context: Context) = adapter(context)?.isEnabled == true

    /** The kind a sensor is by what it offers (a footpod that measures power stays a footpod). */
    private fun kindOf(services: List<UUID>) = when {
        HEART in services -> "heart"
        RUNNING in services -> "footpod"
        CYCLING in services -> "bike"
        POWER in services -> "power"
        else -> null
    }

    fun kindWords(kind: String) = when (kind) {
        "heart" -> "Heart rate"
        "footpod" -> "Footpod"
        "bike" -> "Bike speed and cadence"
        "power" -> "Power meter"
        else -> "Sensor"
    }

    /** Looks for sensors nearby; answers how to stop looking. */
    @SuppressLint("MissingPermission")
    fun scan(context: Context, onFound: (PairedSensor) -> Unit): () -> Unit {
        if (!allowed(context)) return {}
        val scanner = adapter(context)?.bluetoothLeScanner ?: return {}
        val seen = mutableSetOf<String>()
        val callback = object : ScanCallback() {
            override fun onScanResult(callbackType: Int, result: ScanResult) {
                val services = result.scanRecord?.serviceUuids?.map { it.uuid } ?: return
                val kind = kindOf(services) ?: return
                val address = result.device.address
                if (!seen.add(address)) return
                val name = runCatching { result.device.name }.getOrNull() ?: result.scanRecord?.deviceName ?: kindWords(kind)
                onFound(PairedSensor(address, name, kind))
            }
        }
        val filters = listOf(HEART, RUNNING, CYCLING, POWER).map { ScanFilter.Builder().setServiceUuid(ParcelUuid(it)).build() }
        runCatching { scanner.startScan(filters, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback) }
        return { runCatching { scanner.stopScan(callback) } }
    }

    /** Connects the paired sensors (again on their own when they drop, as Android does with autoConnect). */
    @SuppressLint("MissingPermission")
    fun connect(context: Context, list: List<PairedSensor>) {
        if (list.isEmpty() || !allowed(context)) return
        val adapter = adapter(context) ?: return
        for (s in list) {
            if (gatts.containsKey(s.address)) continue
            val device = runCatching { adapter.getRemoteDevice(s.address) }.getOrNull() ?: continue
            setStatus(s.address, "Connecting…")
            val gatt = runCatching { device.connectGatt(context.applicationContext, true, Callback(s), BluetoothDevice.TRANSPORT_LE) }.getOrNull()
            if (gatt != null) gatts[s.address] = gatt
        }
    }

    @SuppressLint("MissingPermission")
    fun disconnect() {
        for (g in gatts.values) runCatching {
            g.disconnect()
            g.close()
        }
        gatts.clear()
        status.value = emptyMap()
        heart = null
        cadence = null
        power = null
        distance = null
        footpodStart = null
        lastWheel = null
        lastCrank = null
    }

    private fun setStatus(address: String, words: String) {
        status.value = status.value + (address to words)
    }

    private fun u8(b: ByteArray, i: Int) = b[i].toInt() and 0xff
    private fun u16(b: ByteArray, i: Int) = u8(b, i) or (u8(b, i + 1) shl 8)
    private fun s16(b: ByteArray, i: Int) = u16(b, i).toShort().toInt()
    private fun u32(b: ByteArray, i: Int) = u16(b, i).toLong() or (u16(b, i + 2).toLong() shl 16)

    /** Heart Rate Measurement: beats a minute, one byte or two. */
    fun parseHeart(b: ByteArray): Int? = when {
        b.size >= 3 && (u8(b, 0) and 1) == 1 -> u16(b, 1)
        b.size >= 2 -> u8(b, 1)
        else -> null
    }?.takeIf { it in 25..250 }

    private fun onHeart(b: ByteArray) {
        parseHeart(b)?.let { heart = Reading(it, System.currentTimeMillis()) }
    }

    /** RSC Measurement: speed (1/256 m/s), cadence (a minute), and the distance (1/10 m) when it's sent. */
    private fun onRunning(b: ByteArray) {
        if (b.size < 4) return
        val now = System.currentTimeMillis()
        val flags = u8(b, 0)
        cadence = Reading(u8(b, 3), now)
        cadenceFrom = "footpod"
        var at = 4
        if (flags and 1 != 0) at += 2
        if (flags and 2 != 0 && b.size >= at + 4) {
            val total = u32(b, at) / 10.0
            val start = footpodStart ?: total.also { footpodStart = it }
            distance = (total - start).coerceAtLeast(0.0)
            distanceFrom = "footpod"
        }
    }

    /** CSC Measurement: wheel turns (speed, distance) and crank turns (cadence), each with its time in 1/1024 s. */
    private fun onCycling(b: ByteArray) {
        if (b.isEmpty()) return
        val now = System.currentTimeMillis()
        val flags = u8(b, 0)
        var at = 1
        if (flags and 1 != 0 && b.size >= at + 6) {
            val revs = u32(b, at)
            val time = u16(b, at + 4)
            lastWheel?.let { (r0, _) ->
                val turns = (revs - r0).coerceIn(0, 100)
                distance = (distance ?: 0.0) + turns * WHEEL_M
                distanceFrom = "bike"
            }
            lastWheel = revs to time
            at += 6
        }
        if (flags and 2 != 0 && b.size >= at + 4) crank(u16(b, at), u16(b, at + 2), now, "bike")
    }

    /** Cycling Power Measurement: watts now, and cadence when the meter sends crank turns. */
    private fun onPower(b: ByteArray, from: String) {
        if (b.size < 4) return
        val now = System.currentTimeMillis()
        val flags = u16(b, 0)
        power = Reading(s16(b, 2).coerceAtLeast(0), now)
        powerFrom = from
        var at = 4
        if (flags and 0x01 != 0) at += 1
        if (flags and 0x04 != 0) at += 2
        if (flags and 0x10 != 0) at += 6
        if (flags and 0x20 != 0 && b.size >= at + 4 && from == "meter") crank(u16(b, at), u16(b, at + 2), now, "bike")
    }

    private fun crank(revs: Int, time: Int, now: Long, from: String) {
        val before = lastCrank
        lastCrank = revs to time
        if (before == null) return
        val turns = (revs - before.first + 65_536) % 65_536
        val ticks = (time - before.second + 65_536) % 65_536
        if (turns > 0 && ticks > 0) {
            cadence = Reading((turns * 60.0 * 1024 / ticks).toInt().coerceIn(0, 250), now)
            cadenceFrom = from
            crankChangedAt = now
        } else if (now - crankChangedAt > 3_000) cadence = Reading(0, now)
    }

    private class Callback(val sensor: PairedSensor) : BluetoothGattCallback() {
        private val pending = ArrayDeque<BluetoothGattDescriptor>()

        @SuppressLint("MissingPermission")
        override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                setStatus(sensor.address, "Connected")
                gatt.discoverServices()
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) setStatus(sensor.address, "Looking for it…")
        }

        @SuppressLint("MissingPermission")
        override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
            pending.clear()
            for ((service, characteristic) in listOf(HEART to HEART_RATE, RUNNING to RSC_MEASUREMENT, CYCLING to CSC_MEASUREMENT, POWER to POWER_MEASUREMENT)) {
                val c = gatt.getService(service)?.getCharacteristic(characteristic) ?: continue
                gatt.setCharacteristicNotification(c, true)
                c.getDescriptor(CCCD)?.let { pending.addLast(it) }
            }
            next(gatt)
        }

        /** One descriptor write at a time (Android drops a second while the first is going). */
        @SuppressLint("MissingPermission")
        @Suppress("DEPRECATION")
        private fun next(gatt: BluetoothGatt) {
            val d = pending.removeFirstOrNull() ?: return
            if (Build.VERSION.SDK_INT >= 33) gatt.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
            else {
                d.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                gatt.writeDescriptor(d)
            }
        }

        override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) = next(gatt)

        override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray) = read(characteristic.uuid, value)

        @Deprecated("Android 12 and older")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) characteristic.value?.let { read(characteristic.uuid, it) }
        }

        private fun read(id: UUID, value: ByteArray) {
            when (id) {
                HEART_RATE -> onHeart(value)
                RSC_MEASUREMENT -> onRunning(value)
                CSC_MEASUREMENT -> onCycling(value)
                POWER_MEASUREMENT -> onPower(value, if (sensor.kind == "footpod") "footpod" else "meter")
            }
        }
    }
}
