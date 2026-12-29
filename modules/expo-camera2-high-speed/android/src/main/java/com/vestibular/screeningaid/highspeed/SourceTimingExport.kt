package com.vestibular.screeningaid.highspeed

/** Closed summary schema for the camera check. No arrays, free text,
 * absolute clocks, paths, identifiers, images, user or patient fields. */
internal object SourceTimingExport {
  private val timeFields = setOf("count", "spanMs", "rate", "longestGapMs", "minimumInteriorSecond")
  private val timelines = setOf("camera2Reported", "callbackArrival", "encoded", "decoded")
  private val flags = setOf(
    "matchedMediaTimestamps", "cameraCountsAgree", "withinDeviceClock",
    "completePairEvidence", "noRepeatFlags", "mediaConsistent",
    "rateBelowOrUnknown120", "rateBelowOrUnknown240",
  )
  private val denied = setOf("measurementAllowed", "lanAllowed", "independentExposureEvidence", "eyeIdentityVerified")
  private val numbers = setOf("elapsedMs", "comparedPairs", "nearDuplicateCandidates")
  private val nullable = setOf("thermalBefore", "thermalAfter", "decodedIntervalsPerDeviceSecond")
  private val keys = flags + denied + numbers + timelines + nullable +
    setOf("format", "mode", "build", "callbackClock", "webReceivedFps", "sampledEyes")

  private fun valid(v: Any?) = v is Number && v.toDouble().isFinite() && v.toDouble() >= 0.0

  fun permits(map: Map<String, Any?>): Boolean {
    if (map.keys != keys || map["format"] != "vestibular-source-timing-1" ||
      map["mode"] != "rear-1280x720-240" || map["build"] != "0.6.0-28" ||
      (map["callbackClock"] != "realtime" && map["callbackClock"] != "unknown") ||
      map["webReceivedFps"] != null || !denied.all { map[it] == false } ||
      !flags.all { map[it] is Boolean } || !numbers.all { valid(map[it]) } ||
      !nullable.all { map[it] == null || valid(map[it]) }) return false
    for (name in timelines) {
      val value = map[name] ?: continue
      if (value !is Map<*, *> || value.keys != timeFields || !value.values.all { valid(it) }) return false
    }
    val eyes = map["sampledEyes"] as? Map<*, *> ?: return false
    return eyes.keys == setOf("usable", "total", "complete") && valid(eyes["usable"]) &&
      valid(eyes["total"]) && eyes["complete"] is Boolean
  }
}
