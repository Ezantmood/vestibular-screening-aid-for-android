package com.vestibular.screeningaid.highspeed

import org.junit.Assert.assertEquals
import org.junit.Test

class PreviewModeTest {
  @Test fun fixedAndVariableTrialsUseTheRegularRecorder() {
    for (max in listOf(24, 30, 60, 90, 119)) {
      assertEquals(PreviewMode.ORDINARY, PreviewMode.select(true, max, max))
      assertEquals(PreviewMode.ORDINARY, PreviewMode.select(true, 15, max))
    }
  }

  @Test fun diagnosticAndHighSpeedModesKeepTheirCapabilityChecks() {
    assertEquals(PreviewMode.CONSTRAINED, PreviewMode.select(false, 15, 30))
    for (max in listOf(120, 240)) {
      assertEquals(PreviewMode.CONSTRAINED, PreviewMode.select(true, max, max))
      assertEquals(PreviewMode.CONSTRAINED, PreviewMode.select(false, max, max))
    }
  }

  @Test(expected = IllegalArgumentException::class)
  fun invalidRangeCannotSelectAnOrdinarySession() {
    PreviewMode.select(true, 60, 30)
  }
}
