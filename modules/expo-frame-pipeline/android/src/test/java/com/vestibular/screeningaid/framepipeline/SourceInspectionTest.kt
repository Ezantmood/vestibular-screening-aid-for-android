package com.vestibular.screeningaid.framepipeline

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceInspectionTest {
  @Test fun cancelledDecodeNeverResumesWithNextFile() {
    val life = SourceInspection()
    val first = life.begin()
    assertFalse(first())
    life.cancel()
    life.cancel()
    val next = life.begin()
    assertTrue(first())
    assertFalse(next())
    life.begin()
    assertTrue(next())
  }

  @Test fun backgroundRejectsNewWorkAndInvalidatesOldWork() {
    val life = SourceInspection()
    val old = life.begin()
    life.foreground(false)
    assertTrue(old())
    assertTrue(runCatching { life.begin() }.isFailure)
    life.foreground(true)
    assertTrue(old())
    assertFalse(life.begin()())
  }
}
