# iOS AGENTS.md

Every target deploys to iOS 26.0, because many active users are still on iOS 26. An API newer than iOS 26.0 needs an `#available` check and an iOS 26 fallback. The compiler names each one when the deployment target is right.
