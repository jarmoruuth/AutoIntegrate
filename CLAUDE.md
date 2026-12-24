# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AutoIntegrate is a PixInsight script (JavaScript/PJSR) that automates initial steps of astronomical image processing. It processes FITS, RAW, and other image formats including LRGB, color/OSC/DSLR, and narrowband files. The script performs calibration, image integration, star alignment, and post-processing enhancements.

## Running and Testing

This is a PixInsight script - no npm/build system. Scripts run directly in PixInsight's JavaScript runtime.

**Run the script:**
- Open `AutoIntegrate.js` in PixInsight Script Editor, press F9
- Or via command line: `run --execute-mode=auto "path/to/AutoIntegrate.js"`

**Testing:**
```bash
# Run with test suite (requires separate TestAutoIntegrate repository)
run -a="autotest_tests_default.txt" --execute-mode=auto "path/to/TestAutoIntegrate/FullProcessing/TestFullProcessing.js"

# Headless mode (no settings persistence)
run -a="do_not_read_settings" -a="do_not_write_settings" --execute-mode=auto "path/to/AutoIntegrate.js"

# Reset PixInsight
run --reset
```

**Static checks (Node.js, run `npm install` in `tools/` once):**
```bash
# Syntax check and check that this.X, engine.X, this.engine.enhancements.X etc. exist in the target class
node tools/check.js

# List methods in a line range and where they are referenced from outside the range
node tools/methodrefs.js AutoIntegrateEngine.js AutoIntegrateEngine <firstline> <lastline>

# Move methods listed in a file to a new module class, updating all references
node tools/movemethods.js AutoIntegrateEngine.js AutoIntegrateEngine <Target.js> <TargetClass> <prop> <methods.txt> [title]
```
Run `node tools/check.js` after moving or renaming methods. PJSR has no static checking, so a missed
rename otherwise fails only at runtime on that code path.

## Architecture

The codebase uses a modular architecture with dependency injection. All modules are loaded via `#include` directives in the main entry point.

**Module initialization chain (AutoIntegrate.js):**
```javascript
var global = new AutoIntegrateGlobal();
var util = new AutoIntegrateUtil(global);
var flowchart = new AutoIntegrateFlowchart(global, util);
var engine = new AutoIntegrateEngine(global, util, flowchart);
var gui = new AutoIntegrateGUI(global, util, engine, flowchart);
```

**Core modules:**

| Module | Responsibility |
|--------|---------------|
| `AutoIntegrateGlobal.js` | Global state, configuration parameters (`this.par`), persistent settings (`this.ppar`), stretching options, narrowband palettes |
| `AutoIntegrateEngine.js` | Main processing engine - integration, alignment, processing flow and shared processing state (largest module ~18K lines) |
| `AutoIntegrateCalibrate.js` | Image calibration, created by the engine as `engine.calibrate` |
| `AutoIntegrateEnhancementsEngine.js` | Enhancements processing, created by the engine as `engine.enhancements`. Processing state stays in the engine and is used via `this.engine` |
| `AutoIntegrateGUI.js` | Main user interface - file selection, options, progress display |
| `AutoIntegrateUtil.js` | Utility functions, PixInsight process wrappers, logging |
| `AutoIntegrateGUITools.js` | GUI helper components and UI builders |
| `AutoIntegrateEnhancementsGUI.js` | Post-processing enhancements UI |
| `AutoIntegrateFlowchart.js` | Processing workflow visualization, records details of each processing step |
| `AutoIntegrateFlowchartReport.js` | Saves the flowchart and processing details as an interactive HTML file with story and flowchart views |
| `AutoIntegrateLDD.js` | Linear Defect Detection |
| `AutoIntegrateBanding.js` | Banding pattern correction |
| `AutoIntegratePreview.js` | Image preview functionality |
| `AutoIntegrateSPCCFilters.js` | SPCC filter sets and QE curves, read from PixInsight `library/filters.xspd` with a built-in copy as fallback, created by the engine as `engine.spccFilters` |

**Independent scripts:**

These are standalone PixInsight scripts that reuse AutoIntegrate modules via `#include`. Each has its own entry point and GUI but shares core functionality:

- `ImageStretching.js` - Standalone image stretching tool
- `GradientCorrection.js` - Standalone gradient correction tool
- `ImageEnhancements.js` - Standalone image enhancement tool
- `NarrowbandCombinations.js` - Standalone narrowband palette mixer
- `SelectiveColor.js` - Standalone Photoshop-style selective color adjustments

## Processing Pipeline

1. File selection (lights, calibration frames)
2. Calibration (bias, dark, flat processing)
3. Quality assessment (ImageAnalysis)
4. Star alignment (StarAlign)
5. Image integration (ImageIntegration with rejection)
6. Post-processing (crop, gradient correction, histogram, noise reduction)
7. Enhancements (stretching, color adjustments)
8. Output

## Code Style

- 4 spaces for indentation (not tabs)
- Follow existing coding conventions in the codebase
- Scripts use PixInsight PJSR framework (JavaScript with PixInsight-specific APIs)

## Related Repositories

- `../website/ruuth.xyz/ai/` - HTML documentation for the script, see Documentation below
- `../TestAutoIntegrate/` - Automated test suite

## Documentation

HTML documentation is in `../website/ruuth.xyz/ai/`, split into pages:

| Page | Content |
|------|---------|
| `AutoIntegrateInfo.html` | Start page, links to other pages, redirects for old anchors |
| `AutoIntegrateGettingStarted.html` | First run, target type, tabs overview, tips |
| `AutoIntegrateGuides.html` | Data guides (LRGB, OSC, narrowband, comet, etc.) |
| `AutoIntegrateProcessing.html` | Processing steps, tool selection, external tools |
| `AutoIntegrateFiles.html` | Files and calibration |
| `AutoIntegrateEnhancements.html` | Enhancements and standalone scripts |
| `AutoIntegrateSetup.html` | Setup, settings, process icons |
| `AutoIntegrateHelp.html` | Troubleshooting and tips |
| `AutoIntegrateAbout.html` | About and supported tools |
| `AutoIntegrate_JSON_Format.html` | Setup JSON file format |

Options reference pages `AutoIntegrateOptions.html`, `AutoIntegrateOptionsSimple.html` and
`AutoIntegrateOptionsEnhancements.html` are generated, do not edit them by hand. Regenerate with
`updateoptions.bat` or `GenerateOptionsPage.py` after running *Write options metadata* in AutoIntegrate.
`python GenerateOptionsPage.py --check` checks options and sources; new options in `this.par` need a
grouping rule in `GenerateOptionsPage.py`.

## Dependencies

- PixInsight application with PJSR support
- PixInsight 1.9.6 build 1723 or newer: the ImageSolver engine is included from the PJSR library
  `<pjsr/astrometry/ImageSolverEngine.js>`. Only `<pjsr/...>` includes stay outside the code
  signature, so do not include other PixInsight scripts (ImageSolverDialog, AnnotateImage)

## Key Configuration Objects

- `global.par` - All processing parameters (100+ settings)
- `global.ppar` - Persistent parameters (saved to PixInsight settings)
- Stretching options defined in `AutoIntegrateGlobal.js`
- Narrowband palettes (SHO, HOS, HSO, etc.) defined in `AutoIntegrateGlobal.js`
