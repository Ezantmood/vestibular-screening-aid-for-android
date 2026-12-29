package com.vestibular.screeningaid.highspeed

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceTimingExportTest {
  private val summary = mapOf<String, Any?>(
    "format" to "vestibular-source-timing-1", "mode" to "rear-1280x720-240", "build" to "0.5.1-26",
    "elapsedMs" to 10001.5, "callbackClock" to "realtime", "camera2Reported" to null,
    "callbackArrival" to null, "encoded" to null, "thermalBefore" to null, "thermalAfter" to 1,
    "decoded" to mapOf("count" to 2100, "spanMs" to 9999, "rate" to 210.1,
      "longestGapMs" to 31, "minimumInteriorSecond" to 200),
    "decodedIntervalsPerDeviceSecond" to 209.99, "matchedMediaTimestamps" to false,
    "cameraCountsAgree" to false, "withinDeviceClock" to false, "comparedPairs" to 2099,
    "nearDuplicateCandidates" to 5, "completePairEvidence" to true,
    "noRepeatFlags" to false, "mediaConsistent" to false, "rateBelowOrUnknown120" to true,
    "rateBelowOrUnknown240" to true, "independentExposureEvidence" to false,
    "eyeIdentityVerified" to false, "webReceivedFps" to null,
    "measurementAllowed" to false, "lanAllowed" to false,
    "sampledEyes" to mapOf("usable" to 6, "total" to 10, "complete" to false),
  )

  @Test fun acceptsOnlyAnonymousAggregateAndNeverUnlocksAnything() {
    assertTrue(SourceTimingExport.permits(summary))
    for (entry in listOf(
      "measurementAllowed" to true, "lanAllowed" to true, "webReceivedFps" to 120,
      "independentExposureEvidence" to true, "eyeIdentityVerified" to true,
      "cameraId" to 0, "sensorTimestampsNs" to listOf(100L), "path" to "/private",
      "encoded" to listOf(1, 2), "sampledEyes" to mapOf("name" to "test"),
      "thermalAfter" to "test", "camera2Reported" to mapOf("time" to 10),
      "build" to "private", "callbackClock" to "private", "elapsedMs" to Double.NaN,
    )) assertFalse(entry.first, SourceTimingExport.permits(summary + entry))
    assertFalse(SourceTimingExport.permits(summary - "webReceivedFps"))
  }
}
