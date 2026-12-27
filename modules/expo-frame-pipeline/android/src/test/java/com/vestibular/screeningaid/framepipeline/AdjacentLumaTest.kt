package com.vestibular.screeningaid.framepipeline

import org.junit.Assert.assertEquals
import org.junit.Test

class AdjacentLumaTest {
  @Test fun firstImageIsNotAnIntervalAndDuplicatesArePreserved() {
    val frames = AdjacentLuma()
    frames.add(floatArrayOf(5f, 8f))
    assertEquals(0, frames.values.size)
    frames.add(floatArrayOf(5f, 8f))
    frames.add(floatArrayOf(6f, 6f))
    frames.add(floatArrayOf(8f, 2f))
    assertEquals(listOf(0.0, 1.5, 3.0), frames.values)
  }

  @Test fun missingImagesNeverBridgeOrDisappear() {
    val frames = AdjacentLuma()
    frames.add(null)
    frames.add(null)
    frames.add(floatArrayOf(4f))
    frames.add(null)
    frames.add(floatArrayOf(4f))
    frames.add(floatArrayOf(5f))
    frames.add(floatArrayOf(6f, 7f))
    assertEquals(listOf(-1.0, -1.0, -1.0, -1.0, 1.0, -1.0), frames.values)
  }
}
