# Native device tests

Nourish uses [Maestro](https://maestro.mobile.dev/) for native smoke tests. The
flow in `.maestro/saved-plan-deletion.yaml` runs against the installed iOS or
Android app and covers:

1. Creating a uniquely named saved plan.
2. Opening deletion, cancelling, and verifying the plan remains.
3. Confirming deletion.
4. Relaunching the app and verifying the deleted plan is still absent.

Build and install the native app on a simulator, emulator, or connected
device, then run the flow from the mobile artifact:

```sh
# Use the only available simulator/emulator.
pnpm --filter @workspace/nourish-mobile run test:native

# Or select a specific device.
MAESTRO_DEVICE="<ios-device-id>" \
  pnpm --filter @workspace/nourish-mobile run test:native:ios

MAESTRO_DEVICE="<android-device-id>" \
  pnpm --filter @workspace/nourish-mobile run test:native:android
```

The release smoke commands use the same deletion flow, but are intended to run
against a release-configured binary that has already been built and installed:

```sh
MAESTRO_DEVICE="<ios-device-id>" \
  pnpm --filter @workspace/nourish-mobile run test:native:ios:release

MAESTRO_DEVICE="<android-device-id>" \
  pnpm --filter @workspace/nourish-mobile run test:native:android:release
```

The iOS bundle identifier is `app.replit.nourish` and the Android package is
`com.ristudio.nourish`. The same Maestro journey is intentionally shared by
both platform commands while each command targets its platform-specific app ID.
Each run clears only the test app's local state and generates a fresh plan name
with `MAESTRO_TEST_ID`.

## Mobile CI

`.github/workflows/mobile-native.yml` runs this flow on every push or pull
request that changes the mobile app or its generated API client:

- The Android job uses an Ubuntu-hosted Pixel 2 emulator, generates the Expo
  Android project, builds and installs the debug app, then runs
  `test:native:android`.
- The iOS job uses a macOS-hosted available iPhone simulator, generates the
  Expo iOS project, builds and installs the debug app, then runs
  `test:native:ios`.
- The `Android release smoke` and `iOS release smoke` jobs build and install
  release-configured binaries (`release` on Android and `Release` on iOS)
  before running the same deletion flow. Release binaries include their
  production JavaScript bundle, so these jobs do not start Metro.

All four jobs install Maestro and upload their command output, Maestro's local
test directory, device logs, and a final simulator/emulator screenshot for
every run. These artifacts are retained for 14 days and are especially useful
when a modal, relaunch, or AsyncStorage assertion fails.
