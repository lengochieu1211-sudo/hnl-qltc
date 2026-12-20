# DEV Hosting hold: PR #682

The current release candidate groups child items using trimmed category labels, but category transfer still selects children by raw label. A mixed legacy label group can partially move while the parent quantity moves in full.

Hold this exact Hosting run before promotion using its existing DEV ref freshness guard. Require a synthetic mounted test covering a same-unit transfer before preparing a new Hosting release. No business data, Firebase configuration, Defect, or PROD change.
