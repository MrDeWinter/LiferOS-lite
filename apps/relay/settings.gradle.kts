// LiferCompanion (it was Relay): LiferOS on the phone, with your texts and calls with people in your CRM.
// Built with npm run relay:build (scripts/relay-build.mjs), which also sets up the tools it needs.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "LiferCompanion"
include(":app")
