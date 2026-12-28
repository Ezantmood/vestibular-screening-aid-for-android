package com.vestibular.screeningaid.highspeed

/** Chosen once when opening the camera. Keep the same session type after every take.
 * This selects a capture API only. A requested range is not a measured frame rate.
 */
internal enum class PreviewMode {
  ORDINARY, CONSTRAINED;

  companion object {
    fun select(clinicianTemporary: Boolean, fpsMin: Int, fpsMax: Int): PreviewMode {
      require(fpsMin in 1..fpsMax) { "Invalid preview range" }
      return if (clinicianTemporary && fpsMax < 120) ORDINARY else CONSTRAINED
    }
  }
}
