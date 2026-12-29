// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "FerrazIdle",
    platforms: [
        .iOS(.v17),
    ],
    products: [
        // xtool takes a .library product and packages it as an iOS app.
        .library(name: "FerrazIdle", targets: ["FerrazIdle"]),
    ],
    targets: [
        .target(name: "FerrazIdle"),
    ],
    swiftLanguageModes: [.v5]
)
