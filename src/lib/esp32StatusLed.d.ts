export declare const ESP32_S3_STATUS_LED: {
  readonly pin: 21
  readonly colorOrder: 'NEO_GRB'
  readonly brightness: 40
  readonly library: string
  readonly libraryUrl: string
  readonly boardNote: string
}

/** @deprecated Use ESP32_S3_STATUS_LED */
export declare const ESP32_S3_ZERO_STATUS_LED: typeof ESP32_S3_STATUS_LED

export declare function buildStatusLedFragments(enabled: boolean): {
  include: string
  headerNote: string
  libraryNote: string
  globals: string
  fns: string
}

export declare function assertStatusLedInSketch(
  ino: string,
  opts: { expectLed: boolean; fullSketch?: boolean },
): void
