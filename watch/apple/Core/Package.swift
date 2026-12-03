// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "FollowThruCore",
    platforms: [
        .watchOS(.v10),
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(name: "FollowThruCore", targets: ["FollowThruCore"]),
    ],
    targets: [
        .target(name: "FollowThruCore"),
        .testTarget(
            name: "FollowThruCoreTests",
            dependencies: ["FollowThruCore"]
        ),
    ]
)
