# Colophon

*Every shot deserves a frame.*

Colophon adds white borders and camera EXIF details to your photos — entirely in your browser. No build step, no dependencies, no uploads: photos are read, framed and exported on your device.

The name comes from publishing: a colophon is the note at the end of a book that records how it was made — the type, the paper, the press. Colophon builds that note from the camera data already inside each photo.

![Colophon](https://img.shields.io/badge/100%25-local-34c759) ![No dependencies](https://img.shields.io/badge/dependencies-none-0b7df5)

**Live demo:** <https://urbanworkbench.github.io/colophon/>

## Run it

Double-click `index.html`, or serve the folder locally:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Everything is plain HTML, CSS and JavaScript, so it also publishes as a static site as-is.

## Mac app

`mac/` holds a small native Swift wrapper (AppKit + WKWebView) that runs the same web app in its own window and integrates with the rest of the Mac:

```bash
bash mac/build.sh          # builds mac/build/Colophon.app
```

It needs the Xcode command line tools (`swiftc`) and macOS 13 or later. Drag the built `Colophon.app` to Applications if you want other apps to find it. Re-run the script after changing the web files — the bundle copies `index.html`, `styles.css`, `js/` and `fonts/` at build time.

- **Open With / Send to Other Application** — the app registers as an image viewer, so Finder's Open With, dropping photos on the dock icon, and ON1 Photo RAW's *Send to Other Application…* open files straight in Colophon. It also has its own **File → Open Photos…** (⌘O).
- **Format handoff** — JPEG, PNG and WebP are passed through untouched. TIFF (what ON1 often sends), HEIC, PSD and raw formats are decoded with ImageIO and converted to a JPEG, carrying the EXIF, GPS and TIFF metadata across so camera, lens, exposure and date still fill the frame.
- **Native saving** — Download photo and Download all show a standard macOS Save panel (and the normal browser download link is used when running the web app).
- **Still fully local** — the window loads the bundled files from inside the app; nothing is uploaded. The build is ad-hoc signed for running on this Mac; distributing it to other Macs would need a Developer ID signature and notarisation, and App Store distribution would need sandboxing and entitlements.

## What it does

- **White border + caption area** around each photo, with nine styles: **Classic**, **Polaroid**, **Gallery**, **Backdrop** and **Editorial** (adjustable border thickness — which can be taken down to 0% on Classic, Gallery and Editorial so the photo runs full-bleed — background white, cream, stone, black or custom, five typefaces, text size and alignment), plus four card styles that draw their own layout:
  - **Backdrop** — a blurred, darkened copy of the photo fills the whole card, the photo sits on it with rounded corners and a soft shadow, and the caption below is set in bold white: the caption (or camera model) leads with a vertical rule and the camera-maker mark beside it, the exposure settings follow in bold, and lens and date sit in a smaller dim line. Maker marks are drawn in the same white as the type, so a dark logo never vanishes into the dark backdrop. Fixed dark background ("Fixed"); works with every output ratio and crop tool.
  - **Editorial** — an editorial page layout with the type over the photograph, in ivory serif: your watermark (text or image) or the date at the top-left, a batch counter (`04 / 12`) at the top-right when several photos are loaded — the date moves into the small metadata line if both corners are busy — and the caption as the large serif headline (falling back to location, camera, exposure, lens or date). Under the headline sits the exposure line, at the bottom-left the camera and lens together (just the lens when the camera is the headline), and at the bottom-right the location, or COLOPHON if there is no watermark brand. An image watermark at the top-left is sized generously (about a quarter of the card width, capped at 42%) so a signature stays legible. Soft dark scrims at the top and bottom keep the type readable. With **Border thickness** at 0% it is full-bleed like an Instagram photo post; with a border it sits inside a blurred copy of the photo with a thin hairline frame. Works with every output ratio and the crop tools; fixed dark background ("Fixed").
  - **Taped Label** — the print gets a torn paper tag below it, held on by a small strip of masking tape. If a caption is set it leads the tag in handwriting, with the typed specs beneath; without one the specs lead. The tag never covers the photo window.
  - **Masking Tape** — one strip of yellow tape across the bottom edge of the print. A caption leads on the tape in handwriting, followed by the printed specs and the handwritten lens, date and location. Border thickness has a 60% minimum so the strip always fits inside the card.
  - **Contact Sheet** — a black film strip with sprocket holes, edge codes, an amber monospace caption and a red LED-style date stamp in the corner of the frame.
  - **Catalogue Card** — an archive record card with a header, hairline rules and the camera, date, exposure and lens written as labelled fields beside the photo. It is always a landscape card: **Original** gives the card's own 5:3 format, and the output-ratio menu is limited to **Catalogue card · 5:3**, **Landscape · 3:2** and **Wide · 16:9** so the data column is never stranded beside a portrait window; portrait photos are cropped to the card's photo window.
  The card styles keep their own fixed colours and typography (the background swatches show “Fixed”; output ratio, crop, zoom, straighten and export size still apply). Taped Label and Masking Tape follow the chosen background colour.
- **Handwritten typeface** — the Typeface menu’s **Handwritten** option switches the classic styles to pen lettering (the bundled Caveat face, with system handwriting fallbacks) and gives the caption a red-pencil underline. Taped Label and Masking Tape use the same handwriting for their notes alongside typewriter or sans specs.
- **Crop & output ratios** — choose the shape of the whole card: Original, 1:1, 4:5, 3:4, 2:3, 4:3, 3:2, 16:9 or 9:16. The border and caption are included in that ratio, so the photo window is cropped to whatever shape is left. The exported file, border and text included, matches the chosen ratio.
- **Move, straighten and zoom** — drag the photo on the preview to reposition the crop (the picture follows the pointer), ⌘/Ctrl-scroll or pinch over it to zoom, or use the Zoom slider (100–500%). Straighten tilts the photo up to ±45° and automatically raises the minimum zoom so no blank corners can appear; turning straighten back down releases that extra zoom again. A rule-of-thirds grid is drawn over the photo window while cropping and is never included in the export. **Reset crop** returns to a centred, unrotated 100% crop.
- **Traditional Polaroid format** — with the **Polaroid** style and the **Original** ratio, the card is locked to classic Polaroid 600 proportions: an 88 × 107 card with a square 79 × 79 image window, 4.5 mm top and side margins and a 23.5 mm bottom band. Border thickness is fixed there (the slider reads “Fixed”); picking any other output ratio while Polaroid is selected gives a Polaroid-style card in that ratio instead.
- **EXIF metadata read locally** from JPEG, PNG (`eXIf` chunk) and WebP files:
  - Camera make/model, normalised to friendly names (e.g. `ILCE-7CM2` → `SONY a7C II`). iPhone photos whose Make/Model fields are missing or left as a generic `Dual camera` are identified from the lens name instead (`iPhone 17`, Apple mark), and iPhone lens names are shown as the lens they are (`Main camera · 5.96mm f/1.6`, `Ultra Wide camera`, `Telephoto camera`, `Front camera`).
  - Lens model (with a `LensSpecification` fallback when the lens name is missing).
  - Focal length, aperture, shutter speed and ISO — with APEX fallbacks and readable formatting (`1/250s`, `8s`, `f/2.8`, `ISO 400`).
  - Shooting date and time.
  - GPS position when the camera or phone recorded one.
- **Maker marks on the photo** — with **Camera & logo** on, the caption shows a small camera-maker mark followed by the model instead of “Shot on …” text: the Apple mark + `iPhone 15 Pro`, `OM SYSTEM` + `OM-1`, the Sony mark + `a7C II`, and so on. Marks are drawn monochrome in the caption colour so they sit with the typography on white or dark backgrounds. Supported makers: Apple, OM System, Olympus, Sony, Canon, Nikon, Fujifilm, Leica, Panasonic, Samsung, Google, DJI, GoPro, Hasselblad, Pentax, Ricoh and Sigma; an unrecognised maker falls back to plain camera text.
- **Location, generalised** — with **Location** on and GPS in the photo, the date line adds the nearest town or region: `Apr 6, 2025 · Banff, Alberta, Canada`, or `Alaska, United States` for remote places. A town within 50 km is used when there is one (inside a 6 km cluster the most populous place wins, so a city is not replaced by one of its neighbourhoods); otherwise the nearest regional centroid. The lookup runs offline against a bundled index of about 65,000 towns and 3,700 regions, loaded only when Location is first needed (about 2.1 MB; roughly 1.1 MB compressed over HTTP). It is a generalisation, not a geocoder: there are no streets or addresses, and border or ocean cases can land in a neighbouring region. Coordinates stay in the browser.
- **35mm-equivalent focal length**, taken from the EXIF tag when present; otherwise calculated from the focal-plane resolution, with a sensor-size fallback for common Sony, Canon, Nikon, Fujifilm, Micro Four Thirds and other camera families. It is off by default; when selected it is added to the frame as e.g. `50mm (75mm equiv.)` only if it differs from the actual focal length.
- **Caption per photo** — click a thumbnail, then type a note that appears under that photo.
- **Watermark** — enter your own watermark text (e.g. `© Your Name`) **or** choose a transparent PNG or SVG image, which replaces the text and keeps its own colours and transparency (SVGs are rasterised at high resolution so they stay crisp in exports; a Remove image button returns to the text). Pick where it lands: on the frame (Classic, Gallery and Polaroid) or on the photo itself in any corner of any style. The default is **On frame · left**, which puts the watermark on the left of the caption bar and aligns the metadata on the right; **On frame · right** mirrors it. On the card styles the frame positions fall back to the photo's bottom-left or bottom-right corner; in **Editorial** the watermark text or image is used as the top-left brand mark instead (image watermarks are sized larger there). A watermark is drawn into previews and exports alike (never into the crop grid), uses the selected typeface for text, and is left out when both text and image are empty. On the Contact Sheet, the LED date stamp occupies the photo's bottom-right corner, so pick another corner for an on-photo mark there.
- **Batch processing** — add as many photos as you like, switch between them, and download all framed results as a single ZIP (`colophon-frames.zip`). Each photo keeps its own crop, zoom, straighten and caption.
- **Export options** — JPEG (quality 70–100%) or PNG, original size or limited to a 4096 px / 2048 px long edge. A **File name suffix** menu names saved photos `Name-framed.jpg` (the default), `Name - colophon.jpg`, `Name-colophon.jpg`, or keeps the original name with no suffix; a batch ZIP is still saved as `colophon-frames.zip`. The preview is rendered at up to 1500 px; exports are rendered natively at the chosen resolution.
- **Sample photo** — the "Try a sample photo" button paints a dusk landscape, injects real EXIF data (Sony a7C II, 99 mm, f/9, 8 s, ISO 250) and runs it through the same parser and renderer. Its GPS position is in Banff, so turning on **Location** shows how the place line works.

## Supported files

| Container | Image decoding | EXIF |
| --- | --- | --- |
| JPEG | Yes | Yes (APP1 / Exif) |
| PNG | Yes | Yes (`eXIf` chunk) |
| WebP | Yes | Yes (`EXIF` chunk) |
| HEIC / HEIF | Browser-dependent (Safari yes, Chrome usually no) | Not parsed |
| AVIF | Browser-dependent | Not parsed |

Images are drawn through `createImageBitmap(..., { imageOrientation: 'from-image' })` (with an `<img>` fallback), so EXIF rotation is respected and the frame is built around the upright photo.

## Files

```text
index.html            app shell and controls
styles.css            visual design and Colophon wordmark
fonts/caveat.css      bundled Caveat handwriting face (woff2 latin subset, embedded as a data URL)
fonts/OFL.txt         SIL Open Font License for Caveat
js/exif.js            EXIF parser (JPEG/PNG/WebP), GPS coordinates, formatter, 35mm calculation, camera identity, tiny EXIF writer
js/brands.js          camera-maker marks: Simple Icons paths plus typographic wordmarks
js/places.js          offline place lookup: nearest town / region labels, lazy-loads the index
js/places-data.js     generated places index (GeoNames; about 2.1 MB, loaded on demand)
js/frame.js           frame layout, output ratios, crop geometry, text fitting, maker marks and canvas rendering
js/zip.js             minimal store-only ZIP writer for batch downloads
js/sample.js          procedural sample photo + EXIF injection
js/app.js             UI state, photo loading, preview, crop interaction and export logic
mac/build.sh          builds the native Mac app bundle with swiftc
mac/Info.plist        bundle metadata, image document types, system requirements
mac/Sources/          AppDelegate (menus, window, open-file handling), WebController (WKWebView + save bridge), FilePrep (ImageIO conversion)
mac/tools/MakeIcns.swift  builds AppIcon.icns from favicon.png
favicon.png           browser tab icon
apple-touch-icon.png  home-screen icon
```

## Notes

- Photos and metadata never leave the browser: all processing is local, and the Location lookup uses the bundled places index requested from the same site when first needed. Nothing is sent to a third party.
- Metadata is burned into the border visually; the exported JPEG/PNG does not embed the original EXIF block, and raw GPS coordinates are never printed — only the generalised place label.
- Very large exports (e.g. a 60 MP photo at original size) depend on the browser's canvas memory limits; choose a 4096 px long edge if an export fails.
- With a fixed output ratio and **Original** export size, the export is sized to the crop at 100% zoom; zooming in keeps the output pixel dimensions and scales the cropped detail up instead. 4096 px and 2048 px settings cap the long edge as usual.
- In a fixed-ratio mode the card keeps the chosen ratio exactly, so the shape of the photo window adjusts as caption lines are added or removed. In **Original** mode the photo window keeps the photo's own shape.
- The panel's "Photo details" section shows exactly which fields were read for the selected photo, including the resolved place when Location has been used.
- Camera-maker marks identify the equipment used; all names and marks are trademarks of their respective owners. Vector paths for Apple, Sony, Nikon, Fujifilm, Leica, Panasonic, Google, Samsung and DJI come from Simple Icons (CC0 1.0 Universal). OM System, Olympus, Canon, GoPro, Hasselblad, Pentax, Ricoh and Sigma are drawn as typographic wordmarks rather than official logo artwork.
- Place data in `js/places-data.js` is generated from GeoNames (`cities5000`, `admin1CodesASCII` and `countryInfo`), © GeoNames, licensed under CC BY 4.0 (https://www.geonames.org/). Region positions in that index are centroids of the listed towns, not official boundaries, so labels are approximate.
- The Handwritten typeface uses Caveat by Impallari Type, licensed under the SIL Open Font License 1.1 (`fonts/OFL.txt`); it is embedded in `fonts/caveat.css` so it works offline and from `file://`. Taped Label and Masking Tape use system-installed typewriter and handwriting faces where Caveat is not available.

## License

MIT — see [LICENSE](LICENSE). Third-party components and attributions are listed in the notes above.
