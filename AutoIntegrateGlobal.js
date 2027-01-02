/*
    AutoIntegrate Global variables.

Copyright (c) 2018-2026 Jarmo Ruuth.

Crop to common area code

      Copyright (c) 2022 Jean-Marc Lugrin.

Window name prefix and icon location code

      Copyright (c) 2021 rob pfile.

This product is based on software from the PixInsight project, developed
by Pleiades Astrophoto and its contributors (https://pixinsight.com/).

*/

#ifndef AUTOINTEGRATEGLOBAL_JS
#define AUTOINTEGRATEGLOBAL_JS

class AutoIntegrateGlobal extends Object
{

constructor() {

super();

/* Following variables are AUTOMATICALLY PROCESSED so do not change format.
 */
this.autointegrate_version = "AutoIntegrate v1.91.1 test1"; // Version, also updated into updates.xri
this.autointegrate_info = "Dual-band and Seestar improvements";  // For updates.xri

this.autointegrate_version_info = [
        "Changes since the previous version:",
        "- Ha and OIII channels from color cameras with a dual-band filter,",
        "  like Seestar with the LP filter",
        "- Narrowband normalization to balance OIII and SII with Ha",
        "- Gold and blue colors for nebulas in the Enhancements tab",
        "- Larger image area when cropping Seestar images"
  ];

/* Interface version changes:
 *    0: Initial version.
 *    1: Fixed settings keys to always use "AutoIntegrate" prefix.
 */
this.interface_version = 1;    // Interface version

this.pixinsight_version_str = "";   // PixInsight version string, e.g. 1.8.8.10
this.pixinsight_version_num = 0;    // PixInsight version number, e.h. 1080810
this.pixinsight_build_num = 0;      // PixInsight build number, e.g. 1601

/*
 * Default STF Parameters
 */
this.DEFAULT_AUTOSTRETCH_SCLIP = -2.80;
this.DEFAULT_AUTOSTRETCH_TBGND = 0.25;

this.expert_mode = false;
this.tabs = [];                     // Store tab controls for enabling/disabling
this.expert_mode_sections = [];     // Store expert mode sections for enabling/disabling
this.expert_mode_controls = [];     // Store expert mode controls for enabling/disabling

/* GUI controls that are created for options in this.par. Filled by util.recordParam
 * when a control is created. Used to write the option metadata file that is used to
 * generate the options documentation, see writeOptionsMetadata in AutoIntegrateGUI.js.
 */
this.gui_controls = [];

this.sectionBackgroundColor = 0xFFD5CCB4;  // Light beige background color for level 2 sections
this.simpleModeColor = 0xFF3498DB;         // Light blue color for simple mode
this.simpleModeStyleSheet =
                  "QPushButton { " +
                  "  color: #FFFFFF; " +
                  "  background-color: #3498DB; " +
                  "  border: 4px solid #050505; " +
                  "  font-weight: bold; " +
                  "  padding: 6px 12px; " +
                  "}";

/*  Blue button style sheet.
                  "QPushButton { " +
                  "  color: #FFFFFF; " +
                  "  background-color: #3498DB; " +
                  "  border: 2px solid #FFD700; " +
                  "  font-weight: bold; " +
                  "  padding: 6px 12px; " +
                  "}";

*/

this.interactiveMode = true;        // true if running in interactive mode
this.processingDate = null;

this.processing_state = {
      none: 0,
      processing: 1,
      enhancements_processing: 2
}

// GUI variables
this.statusInfoLabel = null;         // For update processing status
this.sectionBarControls = [];
this.sectionBars = [];
this.veraluxAutoCalcDLabel = null;

this.do_not_read_settings = false;      // do not read Settings from persistent module settings
this.do_not_write_settings = false;     // do not write Settings to persistent module settings
this.use_default_settings = false;      // true if default settings should be used, read only non-resetable parameters
this.max_lights_per_filter = 0;         // if > 0, use at most this many light files per filter, set from command line or test code
this.force_auto_stretching = false;     // use Auto image stretching even if stretching is explicitly selected, set from command line or test code
this.use_preview = true;
this.is_processing = this.processing_state.none;
this.creating_mask = false;          // flag for creating mask
this.skip_process_value_save = false;   // flag for iterative stretching

this.cancel_processing = false;
this.processing_canceled = false;        // set when processing was canceled, reset at Autorun start
this.unavailable_processes = [];         // enabled processes that are not installed, reset at Autorun start

this.LDDDefectInfo = [];                // { groupname: name,  defects: defects }

// Available stretching tools, the first one is the default
this.image_stretching_values = [ 'Auto STF', 'Masked Stretch', 'VeraLuxHMS', 'Masked+Histogram Stretch', 'Histogram stretch', 'Arcsinh Stretch', 
                                'Histogram direct', 'Logarithmic stretch', 'Asinh+Histogram stretch', 'Square root stretch', 
                                'Shadow stretch', 'Highlight stretch', 'None' ];

// Check if new MultiscaleAdaptiveStretch is available
try {
      var P = new MultiscaleAdaptiveStretch;
      // Add MultiscaleAdaptiveStretch as the second option if not already there
      if (this.image_stretching_values.indexOf('MultiscaleAdaptiveStretch') == -1) {
            this.image_stretching_values.splice(1, 0, 'MultiscaleAdaptiveStretch');
      }
} catch (e) {
      // No changes
}

#ifndef AUTOINTEGRATE_STANDALONE
// Image stretching choices in the main script have Auto as the first and default option.
// Auto is resolved to a stretching method when processing starts.
this.image_stretching_choice_values = [ 'Auto' ].concat(this.image_stretching_values);
#else
this.image_stretching_choice_values = this.image_stretching_values;
#endif

this.enhancements_gradient_correction_values = [ 'Auto', 'ABE', 'DBE', 'GradientCorrection' ];

#ifdef AUTOINTEGRATE_STANDALONE
// Replace GradientCorrection with MultiscaleGradientCorrection for standalone version
this.enhancements_gradient_correction_values[3] = "MultiscaleGradientCorrection";
// Replace Auto with MultiscaleGradientCorrection for standalone version
this.enhancements_gradient_correction_values[0] = "GradientCorrection";
#endif

// Available narrowband palettes.
// Description of the fields
//    name - name of the palette:
//    R, G, B - channel expressions for the palette
//    all - If true this palette is created if All is selected in the UI
//    checkable - If true then the palette can be checked with multiple mappings in the UI
//    sho_mappable - If true the palette can be used in SHO mapping in the enhancements
//    stretched - True if the palette should be stretched before combing to RGB, like dynamic palettes
this.narrowBandPalettes = [
#ifndef AUTOINTEGRATE_STANDALONE
      { name: "Auto", R: "Auto", G: "Auto", B: "Auto", all: false, checkable: false, sho_mappable: false, stretched: false },
#endif
      { name: "SHO", R: "S", G: "H", B: "O", all: true, checkable: true, sho_mappable: false, stretched: false },
      { name: "HOS", R: "H", G: "O", B: "S", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HSO", R: "H", G: "S", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "OHS", R: "O", G: "H", B: "S", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HOO", R: "H", G: "O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "Pseudo RGB", R: "0.75*H + 0.25*S", G: "0.50*S + 0.50*O", B: "0.30*H + 0.70*O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "Natural HOO", R: "H", G: "0.8*O+0.2*H", B: "0.85*O + 0.15*H", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "3-channel HOO", R: "0.76*H+0.24*S", G: "O", B: "0.85*O + 0.15*H", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "Dynamic SHO", R: "(O^~O)*S + ~(O^~O)*H", G: "((O*H)^~(O*H))*H + ~((O*H)^~(O*H))*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: true }, 
      { name: "Dynamic HOO", R: "H", G: "((O*H)^~(O*H))*H + ~((O*H)^~(O*H))*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: true }, 
      { name: "max(R,H),G,B", R: "max(R, H)", G: "G", B: "B", all: false, checkable: true, sho_mappable: false, stretched: false }, 
      { name: "max(RGB,HOO)", R: "max(R, H)", G: "max(G, O)", B: "max(B, O)", all: false, checkable: true, sho_mappable: false, stretched: false }, 
      { name: "HOO Helix", R: "H", G: "(0.4*H)+(0.6*O)", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HOO Gold", R: "H", G: "0.5*H + 0.5*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HSO Mix 1", R: "0.4*H + 0.6*S", G: "0.7*H + 0.3*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HSO Mix 2", R: "0.4*H + 0.6*S", G: "0.4*O + 0.3*H + 0.3*S", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HSO Mix 3", R: "0.5*H + 0.5*S", G: "0.15*H + 0.85*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "HSO Mix 4", R: "0.5*H + 0.5*S", G: "0.5*H + 0.5*O", B: "O", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "L-eXtreme SHO", R: "H", G: "0.5*H+0.5*max(S,O)", B: "max(S,O)", all: true, checkable: true, sho_mappable: true, stretched: false }, 
      { name: "RGB", R: "R", G: "G", B: "B", all: false, checkable: false, sho_mappable: false, stretched: false }, 
      { name: "User defined", R: "", G: "", B: "", all: false, checkable: false, sho_mappable: false, stretched: false },
#ifndef AUTOINTEGRATE_STANDALONE
      { name: "All", R: "All", G: "All", B: "All", all: false, checkable: false, sho_mappable: false, stretched: false }
#endif
];

// If narrowBandPalettes is Auto, we use these mappings to create
// the image.
this.narrowbandAutoMapping = [
      { input: ['L','R','G','B','H'], output: "max(R,H),G,B", check_ha_mapping: true, rgb_stars: false },
      { input: ['R','G','B','H'], output: "max(R,H),G,B", check_ha_mapping: true, rgb_stars: false },
      { input: ['H','O'], output: "HOO", check_ha_mapping: false, rgb_stars: false },
      { input: ['L','R','G','B','H','O'], output: "HOO", check_ha_mapping: false, rgb_stars: true },
      { input: ['R','G','B','H','O'], output: "HOO", check_ha_mapping: false, rgb_stars: true },
      { input: ['S','H','O'], output: "SHO", check_ha_mapping: false, rgb_stars: false },
      { input: ['L','R','G','B','S','H','O'], output: "SHO", check_ha_mapping: false, rgb_stars: true },
      { input: ['R','G','B','S','H','O'], output: "SHO", check_ha_mapping: false, rgb_stars: true }
];


/*
      Parameters that can be adjusted in the GUI
      These can be saved to persistent module settings or 
      process icon and later restored.
      Note that there is another parameter set ppar which are
      saved only to persistent module settings.
      For reset, we need to keep track of GUI element where
      these values are used. Fields where values are stored
      are: .currentItem, .checked, .editText, .setValue, .value

      Optional field applies tells what kind of data an option applies to. It is
      used to tag the options in the generated options documentation, see
      GenerateOptionsPage.py. It can have any of the following words:

            interface   Affects only the user interface, files on disk or logging,
                        not the processed image. Without this an option is assumed
                        to change the processed image.
            color       Applies to color images. Both OSC/DSLR data and RGB that is
                        combined from mono channels are color images.
            osc         Applies only to undebayered OSC, DSLR or RAW data.
            narrowband  Applies to narrowband data or narrowband palettes.
            mono        Applies to mono data with separate filter channels.

      Options that use an external tool are recognized from the option name and
      do not need the applies field.
*/
this.par = {
      // Image processing parameters
      local_normalization: { val: false, def: false, name : "Local normalization", type : 'B' },
      auto_local_normalization: { val: true, def: true, name : "Auto local normalization", type : 'B' },
      fix_column_defects: { val: false, def: false, name : "Fix column defects", type : 'B', ignore_used: true }, // Does not work in V8
      fix_row_defects: { val: false, def: false, name : "Fix row defects", type : 'B', ignore_used: true },       // Does not work in V8
      skip_cosmeticcorrection: { val: false, def: false, name : "No Cosmetic correction", type : 'B', oldname: "Cosmetic correction" },
      skip_imageanalysis: { val: false, def: false, name : "No ImageAnalysis", type : 'B', oldname : [ "No SubframeSelector", "SubframeSelector" ] },
      staralignment_sensitivity: { val: 0.5, def: 0.5, name : "StarAlignment sensitivity", type : 'R' },
      staralignment_maxstarsdistortion: { val: 0.6, def: 0.6, name : "StarAlignment distortion", type : 'R' },
      staralignment_structurelayers: { val: 5, def: 5, name : "StarAlignment layers", type : 'I' },
      staralignment_noisereductionfilterradius: { val: 0, def: 0, name : "StarAlignment noise reduction", type : 'I' },
      comet_align: { val: false, def: false, name : "Comet align", type : 'B' },
      comet_first_xy: { val: '', def: '', name : "Comet align first XY", type : 'S' },
      comet_last_xy: { val: '', def: '', name : "Comet align last XY", type : 'S' },
      binning: { val: 0, def: 0, name : "Binning", type : 'I' },
      binning_resample: { val: 2, def: 2, name : "Binning resample factor", type : 'I' },
      GC_before_channel_combination: { val: false, def: false, name : "GC before channel combination", type : 'B', oldname: "ABE before channel combination", applies : "mono" },
      GC_on_lights: { val: false, def: false, name : "GC on light images", type : 'B', oldname: "ABE on light images" },
      use_GC_on_L_RGB: { val: false, def: false, name : "Use GC on L, RGB", type : 'B', oldname: "Use ABE on L, RGB" },
      use_GC_on_L_RGB_stretched: { val: false, def: false, name : "Use GC on L, RGB stretched", type : 'B', oldname: "Use ABE on L, RGB stretched" },
      use_abe: { val: false, def: false, name : "Use AutomaticBackgroundExtractor", type : 'B' },
      use_dbe: { val: false, def: false, name : "Use DynamicBackgroundExtractor", type : 'B' },
      use_multiscalegradientcorrection: { val: false, def: false, name : "Use MultiscaleGradientCorrection", type : 'B' },
      use_gradientcorrection: { val: false, def: false, name : "Use GradientCorrection", type : 'B' },
      skip_color_calibration: { val: false, def: false, name : "No color calibration", type : 'B', applies : "color" },
      skip_auto_background: { val: false, def: false, name : "No auto background", type : 'B', applies : "color" },
      use_spcc: { val: false, def: false, name : "Use SPCC for color calibration", type : 'B', applies : "color" },
      auto_spcc: { val: true, def: true, name : "Auto SPCC", type : 'B', applies : "color" },
      solve_image: { val: false, def: false, name : "Solve image", type : 'B' },
      use_background_neutralization: { val: false, def: false, name : "Background neutralization", type : 'B', applies : "color" },
      use_fastintegration: { val: false, def: false, name : "Use FastIntegration", type : 'B' },
      use_imageintegration_ssweight: { val: false, def: false, name : "ImageIntegration use SSWEIGHT", type : 'B' },
      skip_noise_reduction: { val: false, def: false, name : "No noise reduction", type : 'B' },
      skip_star_noise_reduction: { val: false, def: false, name : "No star noise reduction", type : 'B' },
      skip_mask_contrast: { val: false, def: false, name : "No mask contrast", type : 'B' },
      skip_sharpening: { val: false, def: false, name : "No sharpening", type : 'B' },
      skip_SCNR: { val: false, def: false, name : "No SCNR", type : 'B', applies : "color" },
      force_new_mask: { val: false, def: false, name : "Force new mask", type : 'B' },
      crop_to_common_area: { val: false, def: false, name : "Crop to common area", type : 'B' },
      unscreen_stars: { val: true, def: true, name : "Unscreen stars", type : 'B' },

      // Saving image
      save_final_image_tiff: { val: false, def: false, name : "Save final image as TIFF", type : 'B', applies : "interface" },
      save_final_image_jpg: { val: false, def: false, name : "Save final image as JPG", type : 'B', applies : "interface" },
      save_final_image_jpg_quality: { val: 80, def: 80, name : "Save final image as JPG quality", type : 'I', applies : "interface" },

      // Other parameters
      calibrate_only: { val: false, def: false, name : "Calibrate only", type : 'B' },
      generate_masters_only: { val: false, def: false, name : "Generate master calibration files only", type : 'B' },
      image_weight_testing: { val: false, def: false, name : "Image weight testing", type : 'B', applies : "interface" },
      early_PSF_check: { val: false, def: false, name : "Early PSF check", type : 'B' },
      debayer_only: { val: false, def: false, name : "Debayer only", type : 'B', applies : "color osc" },
      binning_only: { val: false, def: false, name : "Binning only", type : 'B' },
      extract_channels_only: { val: false, def: false, name : "Extract channels only", type : 'B', applies : "color osc" },
      integrate_only: { val: false, def: false, name : "Integrate only", type : 'B' },
      channelcombination_only: { val: false, def: false, name : "ChannelCombination only", type : 'B', applies : "mono" },
      cropinfo_only: { val: false, def: false, name : "Crop info only", type : 'B' },
      RRGB_image: { val: false, def: false, name : "RRGB", type : 'B', applies : "color mono" },
      batch_mode: { val: false, def: false, name : "Batch mode", type : 'B' },
      fast_mode: { val: false, def: false, name : "Fast mode", type : 'B' },
      fast_mode_opt: { val: 'Subset', def: 'Subset', name : "Fast mode opt", type : 'S' },
      substack_mode: { val: false, def: false, name : "Substack mode", type : 'B' },
      substack_count: { val: 10, def: 10, name : "Substack count", type : 'I' },
      skip_autodetect_filter: { val: false, def: false, name : "Do not autodetect FILTER keyword", type : 'B' },
      skip_autodetect_imagetyp: { val: false, def: false, name : "Do not autodetect IMAGETYP keyword", type : 'B' },
      select_all_files: { val: false, def: false, name : "Select all files", type : 'B', applies : "interface" },
      save_all_files: { val: false, def: false, name : "Save all files", type : 'B', applies : "interface" },
      save_processed_channel_images: { val: false, def: false, name : "Save processed channel images", type : 'B', applies : "interface mono" },
      save_stretched_starless_channel_images: { val: false, def: false, name: "Save starless channel images", type: 'B', applies : "interface mono" },
      stretched_channel_auto_contrast: { val: false, def: false, name : "Stretched channel auto contrast", type : 'B', applies : "mono" },
      no_subdirs: { val: false, def: false, name : "No subdirectories", type : 'B', applies : "interface" },
      create_process_icons: { val: true, def: true, name : "Create process icons", type : 'B', applies : "interface" },
      use_drizzle: { val: false, def: false, name : "Drizzle", type : 'B' },
      drizzle_scale: { val: 2, def: 2, name : "Drizzle scale", type : 'I' },
      auto_drizzle: { val: false, def: false, name : "Auto drizzle", type : 'B' },
      drizzle_drop_shrink: { val: 0.9, def: 0.9, name : "Drizzle drop shrink", type : 'R' },
      keep_integrated_images: { val: false, def: false, name : "Keep integrated images", type : 'B', applies : "interface" },
      windows_at_end: { val: 'Keep integrated and final images', def: 'Keep integrated and final images', name : "Windows at end of processing", type : 'S', applies : "interface" },
      reset_on_setup_load: { val: true, def: true, name : "Reset on setup load", type : 'B', applies : "interface" },
      keep_temporary_images: { val: false, def: false, name : "Keep temporary images", type : 'B', applies : "interface" },
      keep_processed_images: { val: false, def: false, name : "Keep processed images", type : 'B', applies : "interface" },
      debug: { val: false, def: false, name : "Debug", type : 'B', applies : "interface" },
      null_processing: { val: false, def: false, name : "Null processing", type : 'B', applies : "interface" },
      flowchart_debug: { val: false, def: false, name : "Flowchart debug", type : 'B', applies : "interface" },
      print_process_values: { val: false, def: false, name : "Print process values", type : 'B', applies : "interface" },
      create_executed_processes_js: { val: false, def: false, name : "Create ExecutedProcesses.js file", type : 'B', applies : "interface" },
      monochrome_image: { val: false, def: false, name : "Monochrome", type : 'B', applies : "mono" },
      skip_imageintegration_clipping: { val: false, def: false, name : "No ImageIntegration clipping", type : 'B' },
      synthetic_l_image: { val: false, def: false, name : "Synthetic L", type : 'B', applies : "mono" },
      synthetic_missing_images: { val: false, def: false, name : "Synthetic missing image", type : 'B', applies : "mono" },
      force_file_name_filter: { val: false, def: false, name : "Use file name for filters", type : 'B' },
      unique_file_names: { val: false, def: false, name : "Unique file names", type : 'B', applies : "interface" },
      use_starxterminator: { val: false, def: false, name : "Use StarXTerminator", type : 'B' },
      run_get_flowchart_data: { val: true, def: true, name : "Run get flowchart data", type : 'B', skip_reset: true, applies : "interface" },
      flowchart_background_image: { val: true, def: true, name : "Flowchart background image", type : 'B', skip_reset: true, applies : "interface" },
      flowchart_time: { val: true, def: true, name : "Flowchart time", type : 'B', skip_reset: true, applies : "interface" },
      flowchart_saveimage: { val: false, def: false, name : "Flowchart save image", type : 'B', skip_reset: true, applies : "interface" },
      flowchart_savehtml: { val: true, def: true, name : "Flowchart save HTML", type : 'B', skip_reset: true, applies : "interface" },
      flowchart_images: { val: true, def: true, name : "Flowchart small images", type : 'B', skip_reset: true, applies : "interface" },

      use_blurxterminator: { val: false, def: false, name : "Use BlurXTerminator", type : 'B' },
      bxt_sharpen_stars: { val: 0.25, def: 0.25, name : "BlurXTerminator sharpen stars", type : 'R' },
      bxt_adjust_halo: { val: 0.00, def: 0.00, name : "BlurXTerminator adjust halos", type : 'R' },
      bxt_sharpen_nonstellar: { val: 0.90, def: 0.90, name : "BlurXTerminator sharpen nonstellar", type : 'R' },
      bxt_psf: { val: 0, def: 0, name : "BlurXTerminator PSF", type : 'R' },
      bxt_image_psf: { val: false, def: false, name : "BlurXTerminator image PSF", type : 'B' },
      bxt_median_psf: { val: false, def: false, name : "BlurXTerminator median PSF", type : 'B' },
      bxt_correct_only_before_cc: { val: false, def: false, name : "BlurXTerminator correct only before CC", type : 'B' },
      bxt_correct_channels: { val: false, def: false, name : "BlurXTerminator correct only channels", type : 'B', applies : "mono" },

      nxt_denoise: { val: 0.9, def: 0.9, name : "NoiseXTerminator denoise", type : 'R' },
      nxt_iterations: { val: 2, def: 2, name : "NoiseXTerminator iterations", type : 'I' },

      nxt_enable_color_separation: { val: false, def: false, name : "NoiseXTerminator enable color separation", type : 'B' },
      nxt_denoise_intensity: { val: 0.9, def: 0.9, name : "NoiseXTerminator denoise intensity", type : 'R' },
      nxt_denoise_color: { val: 0.9, def: 0.9, name : "NoiseXTerminator denoise color", type : 'R' },

      nxt_enable_frequency_separation: { val: false, def: false, name : "NoiseXTerminator enable frequency separation", type : 'B' },
      nxt_denoise_lf: { val: 0.9, def: 0.9, name : "NoiseXTerminator denoise LF", type : 'R' },
      nxt_denoise_hf: { val: 0.9, def: 0.9, name : "NoiseXTerminator denoise HF", type : 'R' },
      nxt_frequency_scale: { val: 5, def: 5, name : "NoiseXTerminator frequency scale", type : 'R' },

      nxt_tile_overlap: { val: 0.20, def: 0.20, name : "NoiseXTerminator tile overlap", type : 'R' },

      deepsnr_amount: { val: 0.8, def: 0.8, name : "DeepSNR amount", type : 'R' },

      mldenoise_model_path: { val: "", def: "", name : "MLDenoise model path", type : 'S', skip_reset: true },
      mldenoise_amount: { val: 0.90, def: 0.90, name : "MLDenoise amount", type : 'R' },
      mldenoise_high_precision: { val: false, def: false, name : "MLDenoise high precision", type : 'B' },
      mldenoise_local_support: { val: false, def: false, name : "MLDenoise local support", type : 'B' },
      mldenoise_gpu_sessions: { val: 1, def: 1, name : "MLDenoise GPU sessions", type : 'I' },

      mlstarextraction_model_path: { val: "", def: "", name : "MLStarExtraction model path", type : 'S', skip_reset: true },
      mlstarextraction_noise: { val: 1.00, def: 1.00, name : "MLStarExtraction noise", type : 'R' },
      mlstarextraction_high_precision: { val: false, def: false, name : "MLStarExtraction high precision", type : 'B' },
      mlstarextraction_gpu_sessions: { val: 1, def: 1, name : "MLStarExtraction GPU sessions", type : 'I' },

      use_noisexterminator: { val: false, def: false, name : "Use NoiseXTerminator", type : 'B' },
      use_mldenoise: { val: false, def: false, name : "Use MLDenoise", type : 'B' },
      use_starnet2: { val: false, def: false, name : "Use StarNet2", type : 'B' },
      use_mlstarextraction: { val: false, def: false, name : "Use MLStarExtraction", type : 'B' },
      use_deepsnr: { val: false, def: false, name : "Use DeepSNR", type : 'B' },
      use_mlt_noise_reduction: { val: false, def: false, name : "Use MultiscaleLinearTransform noise reduction", type : 'B' },
      use_mlt_sharpening: { val: false, def: false, name : "Use MultiscaleLinearTransform sharpening", type : 'B' },
      auto_builtin_tools_only: { val: false, def: false, name : "Auto built-in tools only", type : 'B' },
      auto_options_in_testmode: { val: false, def: false, name : "Auto options in test mode", type : 'B' },
      win_prefix_to_log_files: { val: false, def: false, name : "Add window prefix to log files", type : 'B', applies : "interface" },
      start_from_imageintegration: { val: false, def: false, name : "Start from ImageIntegration", type : 'B' },
      generate_xdrz: { val: false, def: false, name : "Generate .xdrz files", type : 'B', applies : "interface" },
      autosave_setup: { val: true, def: true, name: "Autosave setup", type: 'B', applies : "interface" },
      use_processed_files: { val: false, def: false, name: "Use processed files", type: 'B' },
      save_cropped_images: { val: false, def: false, name: "Save cropped images", type: 'B', applies : "interface" },

      open_directory: { val: false, def: false, name: "Open directory", type: 'B', applies : "interface" },
      directory_files: { val: "*.fits *.fit", def: "*.fits *.fit", name : "Directory files", type : 'S', applies : "interface" },

      // astrobin variables
      astrobin_L: { val: "", def: "", name : "AstroBin L", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_R: { val: "", def: "", name : "AstroBin R", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_G: { val: "", def: "", name : "AstroBin G", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_B: { val: "", def: "", name : "AstroBin B", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_H: { val: "", def: "", name : "AstroBin H", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_S: { val: "", def: "", name : "AstroBin S", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_O: { val: "", def: "", name : "AstroBin O", type : 'S', skip_reset: true, applies : "interface" },
      astrobin_C: { val: "", def: "", name : "AstroBin C", type : 'S', skip_reset: true, applies : "interface" },

      // Narrowband processing
      narrowband_mapping: { val: this.narrowBandPalettes[0].name, def: this.narrowBandPalettes[0].name, name : "Narrowband mapping", type : 'S', used: true, applies : "narrowband" },
      custom_R_mapping: { val: this.narrowBandPalettes[0].R, def: this.narrowBandPalettes[0].R, name : "Narrowband R mapping", type : 'S', applies : "narrowband" },
      custom_G_mapping: { val: this.narrowBandPalettes[0].G, def: this.narrowBandPalettes[0].G, name : "Narrowband G mapping", type : 'S', applies : "narrowband" },
      custom_B_mapping: { val: this.narrowBandPalettes[0].B, def: this.narrowBandPalettes[0].B, name : "Narrowband B mapping", type : 'S', applies : "narrowband" },
      custom_L_mapping: { val: 'Auto', def: 'Auto', name : "Narrowband L mapping", type : 'S', applies : "narrowband mono" },
      narrowband_linear_fit: { val: 'Auto', def: 'Auto', name : "Narrowband linear fit", type : 'S', applies : "narrowband" },
      narrowband_normalization: { val: false, def: false, name : "Narrowband normalization", type : 'B', applies : "narrowband" },
      narrowband_normalization_oiii_boost: { val: 1.0, def: 1.0, name : "Narrowband normalization OIII boost", type : 'R', applies : "narrowband" },
      narrowband_normalization_sii_boost: { val: 1.0, def: 1.0, name : "Narrowband normalization SII boost", type : 'R', applies : "narrowband" },
      narrowband_normalization_shadow_point: { val: 1.0, def: 1.0, name : "Narrowband normalization shadow point", type : 'R', applies : "narrowband" },
      mapping_on_nonlinear_data: { val: false, def: false, name : "Narrowband mapping on non-linear data", type : 'B', applies : "narrowband" },
      force_narrowband_mapping: { val: false, def: false, name : "Force narrowband mapping", type : 'B', applies : "narrowband" },
      remove_stars_before_stretch: { val: false, def: false, name : "Remove stars early", type : 'B' },
      remove_stars_light: { val: false, def: false, name : "Remove stars light", type : 'B' },
      remove_stars_channel: { val: false, def: false, name : "Remove stars channel", type : 'B', applies : "mono" },
      remove_stars_stretched: { val: false, def: false, name : "Remove stars stretched", type : 'B' },
      create_RGB_stars: { val: false, def: false, name : "RGB stars", type : 'B', applies : "color" },
      use_narrowband_multiple_mappings: { val: false, def: false, name : "Use narrowband multiple mappings", type : 'B', applies : "narrowband" },
      narrowband_multiple_mappings_list: { val: "", def: "", name : "Narrowband multiple mappings list", type : 'S', applies : "narrowband" },

      // Ha to RGB mapping
      use_RGBHa_Mapping: { val: false, def: false, name : "Ha RGB mapping", type : 'B', applies : "narrowband" },
      RGBHa_preset: { val: 'Combine Continuum Subtract', def: 'Combine Continuum Subtract', name : "Ha RGB mapping preset", type : 'S', applies : "narrowband" },
      RGBHa_prepare_method: { val: 'Continuum Subtract', def: 'Continuum Subtract', name : "Ha RGB mapping prepare method", type : 'S', applies : "narrowband" },
      RGBHa_combine_time: { val: 'Stretched', def: 'Stretched', name : "Ha RGB mapping combine time", type : 'S', applies : "narrowband" },
      RGBHa_combine_method: { val: 'Bright structure add', def: 'Bright structure add', name : "Ha RGB mapping combine method", type : 'S', applies : "narrowband" },
      RGBHa_noise_reduction: { val: true, def: true, name : "Ha RGB mapping noise reduction", type : 'B', applies : "narrowband" },
      RGBHa_boost: { val: 1.0, def: 1.0, name : "Ha RGB boost", type : 'R', applies : "narrowband" },
      RGBHa_continuum_amount: { val: 1.0, def: 1.0, name : "Ha RGB continuum amount", type : 'R', applies : "narrowband" },
      RGBHa_gradient_correction: { val: false, def: false, name : "Ha RGB mapping gradient correction", type : 'B', applies : "narrowband" },
      RGBHa_smoothen_background: { val: false, def: false, name : "Ha RGB mapping smoothen background", type : 'B', applies : "narrowband" },
      RGBHa_smoothen_background_value: { val: 25, def: 25, name : "Ha RGB mapping smoothen background value", type : 'R', applies : "narrowband" },
      RGBHa_remove_stars: { val: false, def: false, name : "Ha RGB mapping remove stars", type : 'B', applies : "narrowband" },
      RGBHa_Combine_BoostFactor: { val: 1.0, def: 1.0, name : "Ha RGB mapping combine boost factor", type : 'R', applies : "narrowband" },
      RGBHa_Add_BoostFactor: { val: 0.5, def: 0.5, name : "Ha RGB mapping SPCC boost factor", type : 'R', applies : "narrowband" },
      RGBHa_test_value: { val: 'Mapping', def: 'Mapping', name : "Ha RGB mapping test value", type : 'S', applies : "interface narrowband" },
      
      // Narrowband to RGB mapping
      use_RGBNB_Mapping: { val: false, def: false, name : "Narrowband RGB mapping", type : 'B', applies : "narrowband" },
      RGBNB_use_RGB_image: { val: false, def: false, name : "Narrowband RGB mapping use RGB", type : 'B', applies : "narrowband" },
      RGBNB_gradient_correction: { val: false, def: false, name : "Narrowband RGB mapping gradient correction", type : 'B', applies : "narrowband" },
      RGBNB_linear_fit: { val: false, def: false, name : "Narrowband RGB mapping linear fit", type : 'B', applies : "narrowband" },
      RGBNB_L_mapping: { val: '',  def: '',  name : "Narrowband RGB mapping for L", type : 'S', applies : "narrowband" },
      RGBNB_R_mapping: { val: 'H', def: 'H', name : "Narrowband RGB mapping for R", type : 'S', applies : "narrowband" },
      RGBNB_G_mapping: { val: '', def: '', name : "Narrowband RGB mapping for G", type : 'S', applies : "narrowband" },
      RGBNB_B_mapping: { val: '', def: '', name : "Narrowband RGB mapping for B", type : 'S', applies : "narrowband" },
      RGBNB_L_BoostFactor: { val: 1.2, def: 1.2, name : "Narrowband RGB mapping L boost factor", type : 'R', applies : "narrowband" },
      RGBNB_R_BoostFactor: { val: 1.2, def: 1.2, name : "Narrowband RGB mapping R boost factor", type : 'R', applies : "narrowband" },
      RGBNB_G_BoostFactor: { val: 1.2, def: 1.2, name : "Narrowband RGB mapping G boost factor", type : 'R', applies : "narrowband" },
      RGBNB_B_BoostFactor: { val: 1.2, def: 1.2, name : "Narrowband RGB mapping B boost factor", type : 'R', applies : "narrowband" },
      RGBNB_L_bandwidth: { val: 300, def: 300, name : "Narrowband RGB mapping L bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_R_bandwidth: { val: 100, def: 100, name : "Narrowband RGB mapping R bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_G_bandwidth: { val: 100, def: 100, name : "Narrowband RGB mapping G bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_B_bandwidth: { val: 100, def: 100, name : "Narrowband RGB mapping B bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_H_bandwidth: { val: 3, def: 3, name : "Narrowband RGB mapping H bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_S_bandwidth: { val: 3, def: 3, name : "Narrowband RGB mapping S bandwidth", type : 'R', applies : "narrowband" },
      RGBNB_O_bandwidth: { val: 3, def: 3, name : "Narrowband RGB mapping O bandwidth", type : 'R', applies : "narrowband" },

      // Processing settings
      auto_noise_reduction: { val: true, def: true, name : "Auto noise reduction", type : 'B' },
      channel_noise_reduction: { val: false, def: false, name : "Channel noise reduction", type : 'B', applies : "mono" },
      non_linear_noise_reduction: { val: false, def: false, name : "Non-linear noise reduction", type : 'B' },
      noise_reduction_strength: { val: 3, def: 3, name : "Noise reduction strength", type : 'I' },
      luminance_noise_reduction_strength: { val: 3, def: 3, name : "Noise reduction strength on luminance image", type : 'I', applies : "mono" },
      combined_image_noise_reduction: { val: false, def: false, name : "Do noise reduction on integrated image", type : 'B' },
      processed_image_noise_reduction: { val: false, def: false, name : "Do noise reduction on processed image", type : 'B', oldname : "Do noise reduction on combined image" },
      use_color_noise_reduction: { val: false, def: false, name : "Color noise reduction", type : 'B', applies : "color" },
      use_ACDNR_noise_reduction: { val: true, def: true, name : "Use ACDNR noise reduction", type : 'B' },
      ACDNR_noise_reduction: { val: 1.0, def: 1.0, name : "ACDNR noise reduction", type : 'R' },
      use_weight: { val: 'PSF Signal', def: 'PSF Signal', name : "Weight calculation", type : 'S' },
      ssweight_limit: { val: 0.0000000001, def: 0.0000000001, name : "SSWEIGHT limit", type : 'R' },
      sort_order_type: { val: 'SSWEIGHT', def: 'SSWEIGHT', name : "Filtering sort order", type : 'S' },
      filter_limit1_type: { val: 'PSFSignal', def: 'PSFSignal', name : "Filter limit 1 type", type : 'S' },
      filter_limit1_val: { val: 0, def: 0, name : "Filter limit 1 value", type : 'R' },
      filter_limit2_type: { val: 'FWHM', def: 'FWHM', name : "Filter limit 2 type", type : 'S' },
      filter_limit2_val: { val: 0, def: 0, name : "Filter limit 2 value", type : 'R' },
      filter_limit3_type: { val: 'Eccentricity', def: 'Eccentricity', name : "Filter limit 3 type", type : 'S' },
      filter_limit3_val: { val: 0, def: 0, name : "Filter limit 3 value", type : 'R' },
      filter_limit4_type: { val: 'Stars', def: 'Stars', name : "Filter limit 4 type", type : 'S' },
      filter_limit4_val: { val: 0, def: 0, name : "Filter limit 4 value", type : 'R' },
      outliers_ssweight: { val: false, def: false, name : "Outliers SSWEIGHT", type : 'B' },
      outliers_fwhm: { val: false, def: false, name : "Outliers FWHM", type : 'B' },
      outliers_ecc: { val: false, def: false, name : "Outliers eccentricity", type : 'B' },
      outliers_snr: { val: false, def: false, name : "Outliers SNR", type : 'B' },
      outliers_psfsignal: { val: false, def: false, name : "Outliers PSF Signal", type : 'B' },
      outliers_stars: { val: false, def: false, name : "Outliers Stars", type : 'B' },
      outliers_method: { val: 'Two sigma', def: 'Two sigma', name : "Outlier method", type : 'S' },
      outliers_minmax: { val: false, def: false, name : "Outlier min max", type : 'B' },
      use_linear_fit: { val: 'Auto', def: 'Auto', name : "Linear fit", type : 'S', applies : "color" },

      GC_output_background_model: { val: false, def: false, name : "GC output background model", type : 'B' },

      gc_scale: { val: 5, def: 5, name : "GC scale", type : 'R' },
      gc_smoothness: { val: 0.4, def: 0.4, name : "GC smoothness", type : 'R' },
      gc_automatic_convergence: { val: false, def: false, name : "GC automatic convergence", type : 'B' },
      gc_structure_protection: { val: true, def: true, name : "GC structure protection", type : 'B' },
      gc_protection_threshold: { val: 0.10, def: 0.10, name : "GC protection threshold", type : 'R' },
      gc_protection_amount: { val: 0.50, def: 0.50, name : "GC protection amount", type : 'R' },
      gc_simplified_model: { val: false, def: false, name : "GC simplified model", type : 'B' },
      gc_simplified_model_degree: { val: 1, def: 1, name : "GC simplified model degree", type : 'I' },
      mgc_scale: { val: '1024', def: '1024', name : "MGC scale", type : 'S' },
      mgc_scale_factor: { val: 1.0, def: 1.0, name : "MGC scale factor", type : 'R' },
      mgc_structure_separation: { val: 3, def: 3, name : "MGC structure separation", type : 'I' },
      mgc_auto_scale_factors: { val: true, def: true, name : "MGC auto scale factors", type : 'B' },
      mgc_edge_correction: { val: false, def: false, name : "MGC edge correction", type : 'B' },
      mgc_edge_aggressiveness: { val: 2, def: 2, name : "MGC edge aggressiveness", type : 'I' },
      mgc_allow_mars_mosaics: { val: false, def: false, name : "MGC allow MARS mosaics", type : 'B' },
      mgc_dual_narrowband: { val: 'Auto', def: 'Auto', name : "MGC dual narrowband", type : 'S', applies : "color" },
      
      ABE_degree: { val: 4, def: 4, name : "ABE degree", type : 'I' },
      ABE_correction: { val: 'Subtraction', def: 'Subtraction', name : "ABE correction", type : 'S' },
      ABE_normalize: { val: false, def: false, name : "ABE normalize", type : 'B' },

      dbe_use_background_neutralization: { val: true, def: true, name : "DBE use background neutralization", type : 'B' },
      dbe_use_abe: { val: true, def: true, name : "DBE use ABE", type : 'B' },
      dbe_samples_per_row: { val: 10, def: 10, name : "DBE samples per row", type : 'I' },
      dbe_normalize : { val: true, def: true, name : "DBE normalize", type : 'B' },
      dbe_min_weight : { val: 0.75, def: 0.75, name : "DBE min weight", type : 'R' },
      dbe_weight_mode : { val: 'Balanced', def: 'Balanced', name : "DBE weight mode", type : 'S' },
      dbe_edge_weight : { val: 'Neutral', def: 'Neutral', name : "DBE edge weight", type : 'S' },

      starxterminator_large_overlap: { val: false, def: false, name : "StarXTerminator large overlap", type : 'B' },
      crop_tolerance: { val: 2, def: 2, name : "Crop tolerance", type : 'I' },
      crop_use_rejection_low: { val: true, def: true, name : "Crop use rejection low", type : 'B' },
      crop_rejection_low_limit: { val: 'Auto', def: 'Auto', name : "Crop limit", type : 'S', oldname : "Crop rejection low limit", oldtype : 'R' },
      crop_check_limit: { val: 5, def: 5, name : "Crop check limit", type : 'R' },
      image_stretching: { val: this.image_stretching_choice_values[0], def: this.image_stretching_choice_values[0], name : "Image stretching", type : 'S' },
      stretching_sky_analysis: { val: true, def: true, name : "Auto stretching uses sky analysis", type : 'B' },
      stars_stretching: { val: 'Arcsinh Stretch', def: 'Arcsinh Stretch', name : "Stars stretching", type : 'S' },
      stars_combine: { val: 'Screen', def: 'Screen', name : "Stars combine", type : 'S' },
      STF_linking: { val: 'Auto', def: 'Auto', name : "RGB channel linking", type : 'S', applies : "color" },
      imageintegration_normalization: { val: 'Additive', def: 'Additive', name : "ImageIntegration Normalization", type : 'S' },
      integration_combination: { val: 'Average', def: 'Average', name : "ImageIntegration Combination", type : 'S' },
      imageintegration_weight_overshoot: { val: true, def: true, name : "ImageIntegration weight overshoot protection", type : 'B' },
      imageintegration_weight_overshoot_reject: { val: false, def: false, name : "ImageIntegration reject abnormally weighted images", type : 'B' },
      use_clipping: { val: 'Auto2', def: 'Auto2', name : "ImageIntegration rejection", type : 'S' },

      target_type: { val: 'Default', def: 'Default', name : "Target type", type : 'S' },

      percentile_low: { val: 0.2, def: 0.2, name : "Percentile low", type : 'R' },
      percentile_high: { val: 0.1, def: 0.1, name : "Percentile high", type : 'R' },
      sigma_low: { val: 4.0, def: 4.0, name : "Sigma low", type : 'R' },
      sigma_high: { val: 3.0, def: 3.0, name : "Sigma high", type : 'R' },
      winsorised_cutoff: { val: 5.0, def: 5.0, name : "Winsorised cutoff", type : 'R' },
      linearfit_low: { val: 5.0, def: 5.0, name : "Linear fit low", type : 'R' },
      linearfit_high: { val: 4.0, def: 4.0, name : "Linear fit high", type : 'R' },
      ESD_outliers: { val: 0.3, def: 0.3, name : "ESD outliers", type : 'R' },
      ESD_significance: { val: 0.05, def: 0.05, name : "ESD significance", type : 'R' },
      large_scale_pixel_rejection_high: { val: false, def: false, name : "Large scale pixel rejection high", type : 'B' },
      large_scale_pixel_rejection_low: { val: false, def: false, name : "Large scale pixel rejection low", type : 'B' },
      imageintegration_buffer_size: { val: 0, def: 0, name : "ImageIntegration buffer size", type : 'I' },
      imageintegration_stack_size: { val: 0, def: 0, name : "ImageIntegration stack size", type : 'I' },
      // ESD_lowrelaxation: { val: 1.50, def: 1.50, name : "ESD low relaxation", type : 'R' }, deprecated, use default for old version
      localnormalization_integrated_reference: { val: false, def: false, name : "LocalNormalization integrated reference", type : 'B' },
      use_localnormalization_multiscale: { val: false, def: false, name : "Use LocalNormalization Multiscale", type : 'B' },
      fastintegration_iterations: { val: 2, def: 2, name : "FastIntegration iterations", type : 'I' },
      fastintegration_max_flux: { val: 0.5, def: 0.5, name : "FastIntegration max flux", type : 'R' },
      fastintegration_errortolerance: { val: 1.5, def: 1.5, name : "FastIntegration error tolerance", type : 'R' },
      fastintegration_fast_imageanalysis: { val: true, def: true, name : "FastIntegration fast ImageAnalysis", type : 'B', oldname : "FastIntegration fast SubframeSelector" },
      fastintegration_skip_cosmeticcorrection: { val: true, def: true, name : "FastIntegration skip CosmeticCorrection", type : 'B' },
      drizzle_function: { val: 'Square', def: 'Square', name : "Drizzle function", type : 'S' },
      drizzle_fast_mode: { val: true, def: true, name : "Drizzle fast mode", type : 'B' },

      cosmetic_correction_hot_sigma: { val: 3, def: 3, name : "CosmeticCorrection hot sigma", type : 'I' },
      cosmetic_correction_cold_sigma: { val: 3, def: 3, name : "CosmeticCorrection cold sigma", type : 'I' },
      STF_targetBackground: { val: 0.25, def: 0.25, name : "STF targetBackground", type : 'R' },
      STF_shadowsClipping: { val: -2.80, def: -2.80, name : "STF shadows clipping", type : 'R' },
      MaskedStretch_targetBackground: { val: 0.125, def: 0.125, name : "Masked Stretch targetBackground", type : 'R' },    
      MaskedStretch_prestretch_target: { val: 0.1, def: 0.1, name : "Masked Stretch prestretch target", type : 'R' },    
      Arcsinh_stretch_factor: { val: 50, def: 50, name : "Arcsinh Stretch Factor", type : 'R' },    
      Arcsinh_black_point: { val: 0.01, def: 0.01, name : "Arcsinh Stretch black point", type : 'R' }, 
      Arcsinh_iterations: { val: 3, def: 3, name : "Arcsinh Stretch iterations", type : 'I' }, 

      MAS_targetBackground: { val: 0.15, def: 0.15, name : "MAS targetBackground", type : 'R' },
      MAS_aggressiveness: { val: 0.7, def: 0.7, name : "MAS aggressiveness", type : 'R' },
      MAS_dynamicRangeCompression: { val: 0.4, def: 0.4, name : "MAS dynamic range compression", type : 'R' },
      MAS_contrastRecovery: { val: true, def: true, name : "MAS contrast recovery", type : 'B' },
      MAS_backgroundReference: { val: false, def: false, name : "MAS background reference", type : 'B' },
      MAS_scaleSeparation: { val: '1024', def: '1024', name : "MAS scale separation", type : 'S' },
      MAS_contrastRecoveryIntensity: { val: 1.0, def: 1.0, name : "MAS contrast recovery intensity", type : 'R' },
      MAS_colorSaturation: { val: true, def: true, name : "MAS color saturation", type : 'B', applies : "color" }, 
      MAS_colorSaturation_amount: { val: 0.75, def: 0.75, name : "MAS color saturation amount", type : 'R', applies : "color" },
      MAS_colorSaturation_boost: { val: 0.5, def: 0.5, name : "MAS color saturation boost", type : 'R', applies : "color" },
      MAS_colorSaturation_lightness: { val: true, def: true, name : "MAS color saturation lightness", type : 'B', applies : "color" },

      veralux_processing_mode: { val: 'Ready-to-Use', def: 'Ready-to-Use', name : "VeraLux processing mode", type : 'S' },
      veralux_sensor_profile: { val: 'Default', def: 'Default', name : "VeraLux sensor profile", type : 'S' },
      veralux_target_bg: { val: 0.20, def: 0.20, name : "VeraLux target background", type : 'R' },
      veralux_adaptive_anchor: { val: true, def: true, name : "VeraLux adaptive anchors", type : 'B' },
      veralux_auto_calc_D: { val: false, def: false, name : "VeraLux auto calculate D", type : 'B' },
      veralux_D_value: { val: 2.0, def: 2.0, name : "VeraLux D value", type : 'R' },
      veralux_b_value: { val: 6.0, def: 6.0, name : "VeraLux b value", type : 'R' },
      veralux_convergence_power: { val: 3.5, def: 3.5, name : "VeraLux convergence power", type : 'R' },
      veralux_color_strategy: { val: 0, def: 0, name : "VeraLux color strategy", type : 'R', applies : "color" },
      veralux_color_grip: { val: 1.0, def: 1.0, name : "VeraLux color grip", type : 'R', applies : "color" },
      veralux_shadow_convergence: { val: 1.0, def: 1.0, name : "VeraLux shadow convergence", type : 'R' },

      LRGBCombination_lightness: { val: 0.5, def: 0.5, name : "LRGBCombination lightness", type : 'R', applies : "color mono" },    
      LRGBCombination_saturation: { val: 0.5, def: 0.5, name : "LRGBCombination saturation", type : 'R', applies : "color mono" },    
      LRGBCombination_linearfit: { val: false, def: false, name : "LRGBCombination linear fit", type : 'B', applies : "color mono" },
      linear_increase_saturation: { val: 1, def: 1, name : "Linear saturation increase", type : 'I', applies : "color" },    
      non_linear_increase_saturation: { val: 1, def: 1, name : "Non-linear saturation increase", type : 'I', applies : "color" },    
      use_chrominance: { val: false, def: false, name : "Use chrominance", type : 'B', applies : "color mono" },
      stretch_adjust_shadows: { val: "none", def: "none", name : "Stretch adjust shadows", type : 'S' }, 
      stretch_adjust_shadows_perc: { val: 0.00, def: 0.00, name : "Stretch adjust shadows perc", type : 'R' }, 
      histogram_stretch_type: { val: 'Median', def: 'Median', name : "Histogram stretch type", type : 'S' }, 
      histogram_stretch_target: { val: 0.25, def: 0.25, name : "Histogram stretch target", type : 'R' }, 
      other_stretch_target: { val: 0.25, def: 0.25, name : "Logarithmic stretch target", type : 'R' }, 
      smoothbackground: { val: 0, def: 0, name : "Smooth background", type : 'R' },
      target_name: { val: '', def: '', name : "Target name", type : 'S' }, 
      target_radec: { val: '', def: '', name : "Target RA/DEC", type : 'S' }, 
      target_focal: { val: '', def: '', name : "Target focal length", type : 'S' }, 
      target_pixel_size: { val: '', def: '', name : "Target pixel size", type : 'S' }, 
      target_binning: { val: 'Auto', def: 'Auto', name : "Target binning", type : 'S' }, 
      target_drizzle: { val: 'Auto', def: 'Auto', name : "Target drizzle", type : 'S' }, 
      target_forcesolve: { val: false, def: false, name : "Target force solve", type : 'B' }, 
      spcc_detection_scales: { val: 5, def: 5, name : "SPCC detection scales", type : 'I', applies : "color" }, 
      spcc_noise_scales: { val: 1, def: 1, name : "SPCC noise scales", type : 'I', applies : "color" }, 
      spcc_min_struct_size: { val: 0, def: 0, name : "SPCC min struct size", type : 'I', applies : "color" }, 
      spcc_red_wavelength: { val: 671.60, def: 671.60, name : "SPCC red wavelength", type : 'R', applies : "color" },
      spcc_red_bandwidth: { val: 3, def: 3, name : "SPCC red bandwidth", type : 'R', applies : "color" },
      spcc_green_wavelength: { val: 656.30, def: 656.30, name : "SPCC green wavelength", type : 'R', applies : "color" },
      spcc_green_bandwidth: { val: 3, def: 3, name : "SPCC green bandwidth", type : 'R', applies : "color" },
      spcc_blue_wavelength: { val: 500.70, def: 500.70, name : "SPCC blue wavelength", type : 'R', applies : "color" },
      spcc_blue_bandwidth: { val: 3, def: 3, name : "SSPCC blue bandwidth", type : 'R', applies : "color" },
      spcc_narrowband_mode: { val: false, def: false, name : "SPCC narrowband mode", type : 'B', applies : "color narrowband" },
      spcc_background_neutralization: { val: true, def: true, name : "SPCC background neutralization", type : 'B', applies : "color" },
      spcc_auto_narrowband: { val: true, def: true, name : "SPCC narrowband auto mode", type : 'B', applies : "color narrowband" },
      spcc_white_reference: { val: 'Average Spiral Galaxy', def: 'Average Spiral Galaxy', name : "SPCC white reference", type : 'S', applies : "color" },
      spcc_limit_magnitude: { val: 'Auto', def: 'Auto', name : "SPCC limit magnitude", type : 'S', applies : "color" },
      spcc_filter_set: { val: 'Auto', def: 'Auto', name : "SPCC filter set", type : 'S', applies : "color" },
      spcc_qe_curve: { val: 'Auto', def: 'Auto', name : "SPCC QE curve", type : 'S', applies : "color" },
      spcc_saturation_threshold: { val: 0.75, def: 0.75, name : "SPCC saturation threshold", type : 'R', applies : "color" },
      spcc_min_SNR: { val: 40, def: 40, name : "SPCC min SNR", type : 'R', applies : "color" },
      color_calibration_narrowband: { val: false, def: false, name : "ColorCalibration narrowband", type : 'B', applies : "color narrowband" },
      color_calibration_time: { val: 'auto', def: 'auto', name : "ColorCalibration time", type : 'S', applies : "color" },

      // Extra processing for narrowband
      run_foraxx_mapping: { val: false, def: false, name : "Enh Foraxx mapping", type : 'B', oldname: "Extra Foraxx mapping", applies : "narrowband"},
      foraxx_palette: { val: "SHO", def: "SHO", name : "Enh Foraxx palette", type : 'S', oldname: "Extra Foraxx palette", applies : "narrowband"},
      run_enhancements_narrowband_mapping: { val: false, def: false, name : "Enh narrowband mapping", type : 'B', oldname: "Extra narrowband mapping", applies : "narrowband" },
      enhancements_narrowband_mapping_source_palette: { val: "SHO", def: "SHO", name : "Enh narrowband mapping source palette", type : 'S', oldname: "Extra narrowband mapping source palette", applies : "narrowband" },
      enhancements_narrowband_mapping_target_palette: { val: "HOS", def: "HOS", name : "Enh narrowband mapping target palette", type : 'S', oldname: "Extra narrowband mapping target palette", applies : "narrowband" },
      run_orangeblue_colors: { val: false, def: false, name : "Enh orangeblue colors", type : 'B', oldname: "Extra orangeblue colors", applies : "narrowband" },
      run_orange_hue_shift: { val: false, def: false, name : "Enh narrowband more orange", type : 'B', oldname: "Extra narrowband more orange", applies : "narrowband" },
      run_hue_shift: { val: false, def: false, name : "Enh narrowband hue shift", type : 'B', oldname: "Extra narrowband hue shift", applies : "narrowband" },

      enhancements_selective_color: { val: false, def: false, name : "Enh selective color", type : 'B', applies : "color" },
      enhancements_selective_color_preset: { val: "None", def: "None", name : "Enh selective color preset", type : 'S', applies : "color" },
      enhancements_selective_color_data: { val: null, def: null, name : "Enh selective color data", type : 'O', applies : "color" },

      enhancements_curves: { val: false, def: false, name : "Enh curves", type : 'B' },
      enhancements_curves_highlights: { val: 0, def: 0, name : "Enh curves highlights", type : 'R' },
      enhancements_curves_lights: { val: 0, def: 0, name : "Enh curves lights", type : 'R' },
      enhancements_curves_darks: { val: 0, def: 0, name : "Enh curves darks", type : 'R' },
      enhancements_curves_shadows: { val: 0, def: 0, name : "Enh curves shadows", type : 'R' },
      enhancements_live_preview: { val: true, def: true, name : "Enh live preview", type : 'B', oldname: "Enh curves live preview", applies : "interface" },
      enhancements_live_preview_downsample: { val: false, def: false, name : "Enh live preview downsample", type : 'B', applies : "interface" },

      leave_some_green: { val: false, def: false, name : "Enh narrowband leave some green", type : 'B', oldname: "Extra narrowband leave some green", applies : "narrowband" },
      leave_some_green_amount: { val: 0.50, def: 0.50, name : "Enh narrowband leave some green amount", type : 'R', oldname: "Extra narrowband leave some green amount", applies : "narrowband" },
      run_narrowband_SCNR: { val: false, def: false, name : "Enh narrowband remove green", type : 'B', oldname: "Extra narrowband remove green", applies : "narrowband" },
      remove_magenta_color: { val: false, def: false, name : "Enh remove magenta color", type : 'B', oldname: "Extra remove magenta color", applies : "narrowband" },
      fix_narrowband_star_color: { val: false, def: false, name : "Enh narrowband fix star colors", type : 'B', oldname: "Extra narrowband fix star colors", applies : "narrowband" },
      skip_star_fix_mask: { val: false, def: false, name : "Enh narrowband no star mask", type : 'B', oldname: "Extra narrowband no star mask", applies : "narrowband" },

      // Generic Extra processing
      enhancements_remove_stars: { val: false, def: false, name : "Enh remove stars", type : 'B', oldname: "Extra star removal" },
      enhancements_unscreen_stars: { val: false, def: false, name : "Enh unscreen stars", type : 'B', oldname: "Extra unscreen stars" },
      enhancements_fix_star_cores: { val: false, def: false, name : "Enh fix star cores", type : 'B', oldname: "Extra fix star cores" },
      enhancements_combine_stars: { val: false, def: false, name : "Enh combine starless and stars", type : 'B', oldname: "Extra combine starless and stars" },
      enhancements_combine_stars_mode: { val: 'Screen', def: 'Screen', name : "Enh remove stars combine", type : 'S', oldname: "Extra remove stars combine" },
      enhancements_combine_stars_image: { val: 'Auto', def: 'Auto', name : "Enh stars image", type : 'S', oldname: "Extra stars image" },
      enhancements_combine_stars_reduce: { val: 'None', def: 'None', name : "Enh combine stars reduce", type : 'S', oldname: "Extra combine stars reduce" },
      enhancements_combine_stars_reduce_S: { val: 0.15, def: 0.15, name : "Enh combine stars reduce S", type : 'R', oldname: "Extra combine stars reduce S" },
      enhancements_combine_stars_reduce_M: { val: 1, def: 1, name : "Enh combine stars reduce M", type : 'R', oldname: "Extra combine stars reduce M" },
      enhancements_backgroundneutralization: { val: false, def: false, name : "Enh background neutralization", type : 'B', oldname: "Extra background neutralization" },
      enhancements_GC: { val: false, def: false, name : "Enh GC", type : 'B', oldname: 'Extra ABE' },
      enhancements_GC_method: { val: this.enhancements_gradient_correction_values[0], def: this.enhancements_gradient_correction_values[0], name : "Enh GC method", type : 'S', oldname: "Extra GC method" },
      enhancements_banding_reduction: { val: false, def: false, name : "Enh banding reduction", type : 'B', oldname: "Extra banding reduction" },
      enhancements_darker_background: { val: false, def: false, name : "Enh Darker background", type : 'B', oldname: "Extra Darker background" },
      enhancements_darker_highlights: { val: false, def: false, name : "Enh Darker highlights", type : 'B', oldname: "Extra Darker highlights" },
      enhancements_ET: { val: false, def: false, name : "Enh ExponentialTransformation", type : 'B', oldname: "Extra ExponentialTransformation" },
      enhancements_ET_order: { val: 1.0, def: 1.0, name : "Enh ExponentialTransformation Order", type : 'R', oldname: "Extra ExponentialTransformation Order" },
      enhancements_ET_adjusttype: { val: 'Lights', def: 'Lights', name : "Enh ExponentialTransformation adjust type", type : 'S', oldname: "Extra ExponentialTransformation adjust type" },
      enhancements_HDRMLT: { val: false, def: false, name : "Enh HDRMLT", type : 'B', oldname: "Extra HDRMLT" },
      enhancements_HDRMLT_layers: { val: 6, def: 6, name : "Enh HDRMLT layers", type : 'I', oldname: "Extra HDRMLT layers" },
      enhancements_HDRMLT_overdrive: { val: 0, def: 0, name : "Enh HDRMLT overdrive", type : 'R', oldname: "Extra HDRMLT overdrive" },
      enhancements_HDRMLT_iterations: { val: 1, def: 1, name : "Enh HDRMLT iterations", type : 'I', oldname: "Extra HDRMLT iterations" },
      enhancements_HDRMLT_color: { val: 'None', def: 'None', name : "Enh HDRMLT hue", type : 'S', oldname: "Extra HDRMLT hue", applies : "color" },
      enhancements_LHE: { val: false, def: false, name : "Enh LHE", type : 'B', oldname: "Extra LHE" },
      enhancements_LHE_kernelradius: { val: 110, def: 110, name : "Enh LHE kernel radius", type : 'R', oldname: "Extra LHE kernel radius" },
      enhancements_LHE_contrastlimit: { val: 1.3, def: 1.3, name : "Enh LHE contrast limit", type : 'R', oldname: "Extra LHE contrast limit" },
      enhancements_LHE_adjusttype: { val: 'Lights', def: 'Lights', name : "Enh LHE adjust type", type : 'S', oldname: "Extra LHE adjust type" },
      enhancements_LCT: { val: false, def: false, name : "Enh LCT", type : 'B' },
      enhancements_LCT_amount: { val: 0.9, def: 0.9, name : "Enh LCT amount", type : 'R' },
      enhancements_LCT_edge_threshold: { val: 0.15, def: 0.15, name : "Enh LCT edge threshold", type : 'R' },
      enhancements_LCT_max_scale: { val: 64, def: 64, name : "Enh LCT maximum scale", type : 'R' },
      enhancements_LCT_noise_threshold: { val: 0, def: 0, name : "Enh LCT noise threshold", type : 'R' },
      enhancements_contrast: { val: false, def: false, name : "Enh contrast", type : 'B', oldname: "Extra contrast" },
      enhancements_contrast_iterations: { val: 1, def: 1, name : "Enh contrast iterations", type : 'I', oldname: "Extra contrast iterations" },
      enhancements_auto_contrast: { val: false, def: false, name : "Enh auto contrast", type : 'B', oldname: "Extra auto contrast" },
      enhancements_auto_contrast_limit_low: { val: 0.0000, def: 0.0000, name : "Enh auto contrast limit", type : 'R', oldname: "Extra auto contrast limit" },
      enhancements_auto_contrast_limit_high: { val: 100, def: 100, name : "Enh auto contrast limit high", type : 'R', oldname: "Extra auto contrast limit high" },
      enhancements_auto_contrast_channels: { val: false, def: false, name : "Enh auto contrast channels", type : 'B', oldname: "Extra auto contrast channels", applies : "mono" },
      enhancements_stretch: { val: false, def: false, name : "Enh stretch", type : 'B', oldname: "Extra stretch" },
      enhancements_autostf: { val: false, def: false, name : "Enh AutoSTF", type : 'B', oldname: "Extra AutoSTF" },
      enhancements_signature: { val: false, def: false, name : "Enh signature", type : 'B', oldname: "Extra signature" },
      enhancements_signature_path: { val: "", def: "", name : "Enh signature path", type : 'S', oldname: "Extra signature path" },
      enhancements_signature_scale: { val: 0, def: 0, name : "Enh signature scale", type : 'I', oldname: "Extra signature scale" },
      enhancements_signature_position: { val: 'Bottom left', def: 'Bottom left', name : "Enh signature position", type : 'S', oldname: "Extra signature position" },
      enhancements_shadowclipping: { val: false, def: false, name : "Enh shadow clipping", type : 'B', oldname: "Extra shadow clipping" },
      enhancements_shadowclippingperc: { val: 0.0, def: 0.0, name : "Enh shadow clipping percentage", type : 'R', oldname: "Extra shadow clipping percentage" },
      enhancements_smoothbackground: { val: false, def: false, name : "Enh smooth background", type : 'B', oldname: "Extra smooth background" },
      enhancements_smoothbackgroundval: { val: 0.01, def: 0.01, name : "Enh smooth background value", type : 'R', oldname: "Extra smooth background value" },
      enhancements_smoothbackgroundfactor: { val: 0.5, def: 0.5, name : "Enh smooth background factor", type : 'R', oldname: "Extra smooth background factor" },
      enhancements_normalize_channels: { val: false, def: false, name : "Enh normalize channels", type : 'B', oldname: "Extra normalize channels", applies : "color mono" },
      enhancements_normalize_channels_reference: { val: 'G', def: 'G', name : "Enh normalize channels reference", type : 'S', oldname: "Extra normalize channels reference", applies : "color mono" },
      enhancements_normalize_channels_mask: { val: false, def: false, name : "Enh normalize channels mask", type : 'B', oldname: "Extra normalize channels mask", applies : "color mono" },
      enhancements_normalize_channels_rescale: { val: false, def: false, name : "Enh normalize channels rescale", type : 'B', oldname: "Extra normalize channels rescale", applies : "color mono" },
      enhancements_adjust_channels: { val: false, def: false, name : "Enh adjust channels", type : 'B', oldname: "Extra adjust channels", applies : "color" },
      enhancements_adjust_channels_only_k: { val: false, def: false, name : "Enh adjust channels K", type : 'B', oldname: "Extra adjust channels K", applies : "color" },
      enhancements_adjust_R: { val: 1, def: 1, name : "Enh adjust R", type : 'R', oldname: "Extra adjust R", applies : "color" },
      enhancements_adjust_G: { val: 1, def: 1, name : "Enh adjust G", type : 'R', oldname: "Extra adjust G", applies : "color" },
      enhancements_adjust_B: { val: 1, def: 1, name : "Enh adjust B", type : 'R', oldname: "Extra adjust B", applies : "color" },
      enhancements_adjust_channels_mask: { val: false, def: false, name : "Enh adjust channels mask", type : 'B', applies : "color" },
      enhancements_gold_blue: { val: false, def: false, name : "Enh gold and blue", type : 'B', applies : "narrowband" },
      enhancements_gold_blue_gold: { val: 0.7, def: 0.7, name : "Enh gold and blue gold", type : 'R', applies : "narrowband" },
      enhancements_gold_blue_blue: { val: 0.7, def: 0.7, name : "Enh gold and blue blue", type : 'R', applies : "narrowband" },
      enhancements_gold_blue_balance: { val: 0.3, def: 0.3, name : "Enh gold and blue OIII balance", type : 'R', applies : "narrowband" },
      enhancements_color_curves: { val: false, def: false, name : "Enh color curves", type : 'B', applies : "color" },
      enhancements_color_curves_blue: { val: 0, def: 0, name : "Enh color curves blue", type : 'R', applies : "color" },
      enhancements_color_curves_green: { val: 0, def: 0, name : "Enh color curves green", type : 'R', applies : "color" },
      enhancements_color_curves_strength: { val: 0, def: 0, name : "Enh color curves strength", type : 'R', applies : "color" },
      enhancements_force_new_mask: { val: true, def: true, name : "Enh force new mask", type : 'B', oldname: "Extra force new mask" },
      enhancements_range_mask: { val: false, def: false, name : "Enh range_mask", type : 'B', oldname: "Extra range_mask" },
      enhancements_auto_reset: { val: true, def: true, name : "Enh auto reset", type : 'B', oldname: "Extra auto reset", applies : "interface" },
      enhancements_shadow_enhance: { val: false, def: false, name : "Enh shadow enhance", type : 'B', oldname: "Extra shadow enhance" },
      enhancements_highlight_enhance: { val: false, def: false, name : "Enh highlight enhance", type : 'B', oldname: "Extra highlight enhance" },
      enhancements_gamma: { val: false, def: false, name : "Enh gamma", type : 'B', oldname: "Extra gamma" },
      enhancements_gamma_value: { val: 1, def: 1, name : "Enh gamma value", type : 'R', oldname: "Extra gamma value" },
            
      enhancements_noise_reduction: { val: false, def: false, name : "Enh noise reduction", type : 'B', oldname: "Extra noise reduction" },
      enhancements_ACDNR: { val: false, def: false, name : "Enh ACDNR noise reduction", type : 'B', oldname: "Extra ACDNR noise reduction" },
      enhancements_color_noise: { val: false, def: false, name : "Enh color noise reduction", type : 'B', oldname: "Extra color noise reduction", applies : "color" },
      enhancements_star_noise_reduction: { val: false, def: false, name : "Enh star noise reduction", type : 'B', oldname: "Extra star noise reduction" },
      enhancements_sharpen: { val: false, def: false, name : "Enh sharpen", type : 'B', oldname: "Extra sharpen" },
      enhancements_sharpen_iterations: { val: 1, def: 1, name : "Enh sharpen iterations", type : 'I', oldname: "Extra sharpen iterations" },
      enhancements_unsharpmask: { val: false, def: false, name : "Enh unsharpmask", type : 'B', oldname: "Extra unsharpmask" },
      enhancements_unsharpmask_stddev: { val: 2, def: 2, name : "Enh unsharpmask stddev", type : 'R', oldname: "Extra unsharpmask stddev" },
      enhancements_unsharpmask_amount: { val: 0.8, def: 0.8, name : "Enh unsharpmask amount", type : 'R', oldname: "Extra unsharpmask amount" },
      enhancements_highpass_sharpen: { val: false, def: false, name : "Enh highpass sharpen", type : 'B', oldname: "Extra highpass sharpen" },
      enhancements_highpass_sharpen_method: { val: 'Default', def: 'Default', name : "Enh highpass sharpen method", type : 'S', oldname: "Extra highpass sharpen method" },
      enhancements_highpass_sharpen_layers: { val: 5, def: 5, name : "Enh highpass sharpen layers", type : 'I', oldname: "Extra highpass sharpen layers" },
      enhancements_highpass_sharpen_keep_images: { val: false, def: false, name : "Enh highpass sharpen keep images", type : 'B', oldname: "Extra highpass sharpen keep images", applies : "interface" },
      enhancements_highpass_sharpen_combine_only: { val: false, def: false, name : "Enh highpass sharpen combine only", type : 'B', oldname: "Extra highpass sharpen combine only" },
      enhancements_highpass_sharpen_noise_reduction: { val: false, def: false, name : "Enh highpass sharpen noise reduction", type : 'B', oldname: "Extra highpass sharpen noise reduction" },
      enhancements_clarity: { val: false, def: false, name : "Enh clarity", type : 'B', oldname: "Extra clarity" },
      enhancements_clarity_stddev: { val: 100, def: 100, name : "Enh clarity stddev", type : 'R', oldname: "Extra clarity stddev" },
      enhancements_clarity_amount: { val: 0.3, def: 0.3, name : "Enh clarity amount", type : 'R', oldname: "Extra clarity amount" },
      enhancements_clarity_mask: { val: false, def: false, name : "Enh clarity mask", type : 'B', oldname: "Extra clarity mask" },
      enhancements_saturation: { val: false, def: false, name : "Enh saturation", type : 'B', oldname: "Extra saturation", applies : "color" },
      enhancements_saturation_amount: { val: 1, def: 1, name : "Enh saturation amount", type : 'R', applies : "color" },
      enhancements_less_saturation: { val: false, def: false, name : "Enh less saturation", type : 'B', applies : "color" },
      enhancements_smaller_stars: { val: false, def: false, name : "Enh smaller stars", type : 'B', oldname: "Extra smaller stars" },
      enhancements_smaller_stars_iterations: { val: 1, def: 1, name : "Enh smaller stars iterations", type : 'I', oldname: "Extra smaller stars iterations" },
      enhancements_apply_no_copy_image: { val: false, def: false, name : "Apply no copy image", type : 'B', applies : "interface" },
      enhancements_rotate: { val: false, def: false, name : "Enh rotate", type : 'B', oldname: "Extra rotate" },
      enhancements_rotate_degrees: { val: '180', def: '180', name : "Enh rotate degrees", type : 'S', oldname: "Extra rotate degrees" },
      enhancements_color_calibration: { val: false, def: false, name : "Enh color calibration", type : 'B', oldname: "Extra color calibration", applies : "color" },
      enhancements_solve_image: { val: false, def: false, name : "Enh solve image", type : 'B', oldname: "Extra solve image" },
      enhancements_ha_mapping: { val: false, def: false, name : "Enh ha mapping", type : 'B', oldname: "Extra ha mapping", applies : "narrowband" },
      enhancements_highlight_color: { val: false, def: false, name : "Enh highlight color", type : 'B', applies : "color" },

      // Calibration settings
      debayer_pattern: { val: "Auto", def: "Auto", name : "Debayer", type : 'S', applies : "color osc" },
      banding_reduction: { val: false, def: false, name : "Banding reduction", type : 'B', applies : "color osc" },
      banding_reduction_protect_highlights: { val: false, def: false, name : "Banding reduction protect highlights", type : 'B', applies : "color osc" },
      banding_reduction_amount: { val: 1, def: 1, name : "Banding reduction amount", type : 'R', applies : "color osc" },
      extract_channel_mapping: { val: "None", def: "None", name : "Extract channel mapping", type : 'S', applies : "color osc" },
      extract_channel_ha_leak: { val: 0.2, def: 0.2, name : "Extract channel Ha leak", type : 'R', applies : "color osc narrowband" },
      create_superbias: { val: false, def: false, name : "Superbias", type : 'B' },
      bias_use_on_lights: { val: false, def: false, name : "Bias use on lights", type : 'B' },
      bias_use_on_darks: { val: false, def: false, name : "Bias use on darks", type : 'B' },
      bias_master_files: { val: false, def: false, name : "Bias master files", type : 'B' },
      pre_calibrate_darks: { val: false, def: false, name : "Pre-calibrate darks", type : 'B' },
      optimize_darks: { val: false, def: false, name : "Optimize darks", type : 'B' },
      dark_master_files: { val: false, def: false, name : "Dark master files", type : 'B' },
      flat_dark_master_files: { val: false, def: false, name : "Flat dark master files", type : 'B' },
      flat_master_files: { val: false, def: false, name : "Flat master files", type : 'B' },
      stars_in_flats: { val: false, def: false, name : "Stars in flats", type : 'B' },
      use_darks_on_flat_calibrate: { val: false, def: false, name : "Use darks on flats", type : 'B' },
      lights_add_manually: { val: false, def: false, name : "Add lights manually", type : 'B', applies : "interface" },
      integrated_lights: { val: false, def: false, name : "Integrated lights", type : 'B', applies : "interface" },
      flats_add_manually: { val: false, def: false, name : "Add flats manually", type : 'B', applies : "interface" },
      flatdarks_add_manually: { val: false, def: false, name : "Add flat darks manually", type : 'B', applies : "interface" },
      skip_blink: { val: false, def: false, name : "No blink", type : 'B', used: true, applies : "interface" },  // Only if not using preview
      auto_output_pedestal: { val: true, def: true, name : "Auto output pedestal", type : 'B' },
      output_pedestal: { val: 0, def: 0, name : "Output pedestal", type : 'I' },
      

      // Misc settings
      show_flowchart: { val: true, def: true, name : "Show flowchart", type : 'B', skip_reset: true, ignore_used: true, applies : "interface" },     // Ignore because when not using preview
      preview_autostf: { val: true, def: true, name : "Preview AutoSTF", type : 'B', applies : "interface" },
      preview_browse_autostf: { val: true, def: true, name : "Preview AutoSTF when browsing", type : 'B', applies : "interface" },
      preview_resample: { val: false, def: false, name : "Preview resample", type : 'B', applies : "interface" },
      preview_resample_target: { val: 2000, def: 2000, name : "Preview resample target", type : 'I', applies : "interface" },

      // Old persistent settings, moved to generic settings
      start_with_empty_window_prefix: { val: false, def: false, name: "startWithEmptyPrefixName", type: 'B', applies : "interface" }, // Do we always start with empty prefix
      use_manual_icon_column: { val: false, def: false, name: "manualIconColumn", type: 'B', applies : "interface" }                  // Allow manual control of icon column
};

this.default_startup_image_name = "startup.jpg";

/*
      Parameters that are persistent and are saved to only Settings and
      restored only from Settings at the start.
      Note that there is another parameter set par which are saved to 
      process icon.
*/
this.ppar = {
      win_prefix: '',         // Current active window name prefix
      autocontinue_win_prefix: '', // AutoContinue window name prefix
      prefixArray: [],        // Array of prefix names and icon count, 
                              // every array element is [icon-column, prefix-name, icon-count]
      userColumnCount: -1,    // User set column position, if -1 use automatic column position
      lastDir: '',            // Last save or load dir, used as a default when dir is unknown
      masterDir: '',          // Last master calibration files dir
      savedVersion: "",       // Saved version of the script
      savedInterfaceVersion: 0,     // Saved interface version of the script
      preview: {
            use_preview: true,           // Show image preview on dialog preview window
            side_preview_visible: true,   // Always true, show image preview on the side of the dialog
            use_large_preview: true,      // Always true, use large preview window
            preview_sizes: [],            // Array of [ screen_size, width, height ]
            preview_width: 0,             // Current preview width, default set in getPreviewSize.
            preview_height: 0,            // Current preview height, default set in getPreviewSize.
            side_preview_width: 0,        // Current side preview width, default set in getPreviewSize.
            side_preview_height: 0,       // Current side preview height, default set in getPreviewSize.
            show_histogram: true,         // Show histogram in preview window
            histogram_height: 0,          // Histogram height in preview window, default set in getPreviewSize.
            side_histogram_height: 0,     // Histogram height in side preview window, default set in getPreviewSize.
            black_background: false       // Use pure black as image background
      },
      use_single_column: false,     // deprecated, always false: show all options in a single column
      use_more_tabs: true,          // deprecated, always true: use more tabs for parameters and settings
      files_in_tab: true,           // deprecated, always true: show files in a tab
      show_startup_image: true,     // show startup image
      startup_image_name: this.default_startup_image_name
};

// Run results for testing
this.run_results = {
      processing_steps_file: '',    // file where processing steps were written
      final_image_file: '',         // final image file
      fatal_error: '',              // if non-empty, fatal error during processing
      processing_errors: '',        // processing errors reported during processing
      testmode_log_name: '',        // test mode log file name
      intermediate_dirs: []         // AutoOutput and AutoCalibrated directories used during processing
};

this.console_hidden = false;  // true if console is hidden

this.debayerPattern_values = [ "Auto", "RGGB", "BGGR", "GBRG", 
                               "GRBG", "GRGB", "GBGR", "RGBG", 
                               "BGRG", "None" ];
this.debayerPattern_enums = [ Debayer.Auto, Debayer.RGGB, Debayer.BGGR, Debayer.GBRG,
                              Debayer.GRBG, Debayer.GRGB, Debayer.GBGR, Debayer.RGBG,
                              Debayer.BGRG, Debayer.Auto ];

this.saved_measurements = null;
this.saved_measurements_sorted = null;

this.screen_width = 1680;      // This is updated in initialization
this.screen_height = 1050;     // This is updated in initialization

this.get_flowchart_data = false;    // true if we are running in flowchart mode
this.flowchartWindows = [];   // array of flowchart window ids
this.flowchartData = null;    // flowchart data
this.flowchartActiveId = 0;   // active flowchart id
this.flowchartOperationList = []; // array of flowchart operations
this.flowchart_image = null;  // flowchart image to save to file

this.run_auto_continue = false;
this.write_processing_log_file = true;  // if we fail very early we set this to false
this.shadow_clip_value = 0.01;

this.is_gc_process = true;          // true if we have GradientCorrection process available
this.is_mgc_process = true;         // true if we have MultiscaleGradientCorrection process available

this.outputRootDir = "";
this.saved_outputRootDir = null;   // output directory before it was set from an image file path, null if not set from an image
this.openedLightsDirectories = []; // we keep track of directories where we have opened lights files
this.lightFileNames = null;
this.darkFileNames = null;
this.biasFileNames = null;
this.flatdarkFileNames = null;
this.flatFileNames = null;
this.best_ssweight = 0;
this.best_image = null;
this.user_selected_best_image = null;
this.user_selected_reference_image = [];  // array of [image, filter]
this.star_alignment_image = null;
this.exclusion_areas = {
      polygons: [],     // array of polygons for exclusion areas
      image_width: 0,   // image width for exclusion areas
      image_height: 0   // image height for exclusion areas
};

this.imageanalysis_call_count = 0;     // number of times ImageAnalysis was called, for debugging
this.substack_number = 0;

this.processed_channel_images = [];

this.enhancements_target_image_id = null;       // id of target image window for enhancements
this.enhancements_target_histogram_info = null;

this.processing_steps = "";
this.processing_errors = "";
this.processing_warnings = "";
this.enhancements_info = [];    // enhancements info steps from last Apply, array of [ txt]
this.all_windows = [];
this.iconPoint = null;
this.iconStartRow = 0;   // Starting row for icons, AutoContinue start from non-zero position

this.lightFilterSet = null;
this.flatFilterSet = null;
this.flatDarkFilterSet = null;

// These are initialized by util.setDefaultDirs
this.AutoOutputDir = null;
this.AutoCalibratedDir = null;
this.AutoMasterDir = null;
this.AutoProcessedDir = null;

this.pages = {
      LIGHTS : 0,
      BIAS : 1,
      DARKS : 2,
      FLATS : 3,
      FLAT_DARKS : 4,
      END : 5
};

this.columnCount = 0;          // A column position
this.haveIconized = 0;

/* Possible start images for AutoContinue.
 * These are used to determine what images are available for AutoContinue.
 * The numbering order is important as we use it for comparison.
 */
this.start_images = {
      NONE : 0,
      RGB : 1,                  // Integrated RGB color image
      L_R_G_B : 2,              // Integrated channel images
      RGB_GC : 3,               // Gradient corrected integrated RGB color image
      L_R_G_B_GC : 4,           // Gradient corrected integrated channel images
      RGB_HT : 5,               // Histogram transformed RGB image
      L_RGB_HT : 6,             // Histogram transformed L+RGB image
      FINAL : 7,                // Final image
      CALIBRATE_ONLY : 8
};

this.temporary_windows = [];

// known window names
this.integration_LRGB_windows = [
      "Integration_L",  // must be first
      "Integration_R",
      "Integration_G",
      "Integration_B",
      "Integration_H",
      "Integration_S",
      "Integration_O"
];

this.integration_color_windows = [
      "Integration_RGB"
];

// Image that contains the automatic crop information as a crop preview.
// The old name is still checked in AutoContinue.
this.crop_info_image_name = "AutoCropInfo";
this.crop_info_image_name_old = "LowRejectionMap_ALL";

this.integration_data_windows = [
      this.crop_info_image_name,
      this.crop_info_image_name_old,
      "AutoBackgroundModel"
];

// Intermediate windows checked before AutoContinue.
// These should not exist before AutoContinue.
this.intermediate_windows = [
      "Integration_L_processed",
      "Integration_RGB_processed",
      "Integration_RGB_combined",
      "Integration_L_HT",
      "Integration_RGB_HT",
      "Integration_LRGB_HT"
];

this.fixed_windows = [
      "Mapping_L",
      "Mapping_R",
      "Mapping_G",
      "Mapping_B",
      "Integration_RGB",
      "Integration_L_NB",
      "Integration_R_NB",
      "Integration_G_NB",
      "Integration_B_NB",
      "Integration_H_NB",
      "Integration_S_NB",
      "Integration_O_NB",
      // "Integration_RGB_narrowband",
      // "Integration_L_start",
      // "Integration_RGB_start",
      "Integration_L_crop",
      "Integration_L_processed",
      "Integration_L_NB_processed",
      "Integration_RGB_processed",
      "Integration_RGB_NB_processed",
      "Integration_RGB_combined",
      "Integration_L_HT",
      "Integration_L_NB_HT",
      "Integration_RGB_HT",
      "Integration_RGB_NB_HT",
      "copy_Integration_RGB_HT",
      "copy_Integration_RGB_NB_HT",
      "Integration_LRGB_HT",
      "Integration_LRGB_NB_HT",
      "copy_Integration_LRGB_HT",
      "copy_Integration_LRGB_NB_HT",
      "AutoMask",
      "AutoStarMask",
      "AutoStarFixMask",
      "SubframeSelector",
      "Measurements",
      "Expressions",
      "L_win_mask",
      "Integration_L_map_processed",
      "Integration_L_map_HT",
      "Integration_L_map_pm_processed",
      "Integration_L_map_pm_noGC",
      "Integration_L_map_pm_HT"
];

this.calibrate_windows = [
      "AutoMasterBias",
      "AutoMasterSuperBias",
      "AutoMasterFlatDark_L",
      "AutoMasterFlatDark_R",
      "AutoMasterFlatDark_G",
      "AutoMasterFlatDark_B",
      "AutoMasterFlatDark_H",
      "AutoMasterFlatDark_S",
      "AutoMasterFlatDark_O",
      "AutoMasterFlatDark_C",
      "AutoMasterDark",
      "AutoMasterFlat_L",
      "AutoMasterFlat_R",
      "AutoMasterFlat_G",
      "AutoMasterFlat_B",
      "AutoMasterFlat_H",
      "AutoMasterFlat_S",
      "AutoMasterFlat_O",
      "AutoMasterFlat_C"
];

/* Final processed window names, depending on input data and options used.
 * These may have Drizzle prefix if that option is used.
 */
this.final_windows = [
      "AutoLRGB",
      "AutoRRGB",
      "AutoRGB",
      "AutoMono"
];

this.test_image_ids = [];      // Test images

this.ai_use_persistent_module_settings = true;  // read some defaults from persistent module settings
this.testmode = false;                          // true if we are running in test mode
this.testmode_log = "";                         // output for test mode, if any, to testmode.log file
this.test_progress_callback = null;             // test program callback for processing progress

if (this.autointegrate_version.indexOf("test") > 0) {
      this.autointegrateinfo_link = "https://ruuth.xyz/test/AutoIntegrateInfo.html";
} else {
      this.autointegrateinfo_link = "https://ruuth.xyz/AutoIntegrateInfo.html";
}

this.rootingArr = [];            // for rooting objects
this.debug = false;              // true to enable debug output to console and additional debug checks
this.debug_ml_ignore_model_path = false;   // true to test MLDenoise and MLStarExtraction without setting modelPath, set manually

/* Functions
this.getDirectoryInfo = getDirectoryInfo;
this.setParameterValue = setParameterValue;
this.isParameterChanged = isParameterChanged;
this.reportUnusedParameters = reportUnusedParameters;
 */
    } // constructor

// Set parameter value and check possible mappings
setParameterValue(param, val) {
      if (param.name == "Target type") {
            if (val == "Small bright nebula" || val == "Large nebula") {
                  param.val = "Nebula";
                  return;
            }
      }
      if (param.type == 'S' && param.oldtype == 'R' && typeof val == "number") {
            // Old numeric value, remove extra digits of a 32-bit value
            val = String(Math.round(val * 10000) / 10000);
      }
      param.val = val;
      param.auto_selected = false;   // Value set explicitly, not an automatically selected tool
      if (param.set_callback != undefined) {
            if (this.debug) console.writeln("setParameterValue call set_callbacklback for " + param.name);
            param.set_callback(param);
      } else {
            if (this.debug) console.writeln("setParameterValue, param.name=" + param.name + ", val=" + val);
      }
};

// Check if parameter value is changed from default
isParameterChanged(param) {
      if (param.is_changed_callback != undefined) {
            if (this.debug) console.writeln("isParameterChanged callback for " + param.name);
            return param.is_changed_callback(param);
      } else {
            if (this.debug) console.writeln("isParameterChanged default for " + param.name);
            // Tool selected automatically by the engine is not a user change
            return param.val != param.def && !param.auto_selected;
      }
};

getDirectoryInfo(simple_text) {
      var header = "<p>AutoIntegrate output files go to the following subdirectories:</p>";
      var info = [
            "AutoProcessed contains processed final images. Also integrated images and log output is here.",
            "AutoOutput contains intermediate files generated during processing",
            "AutoMaster contains generated master calibration files",
            "AutoCalibrated contains calibrated light files"
      ];
      if (simple_text) {
            return header + "\n" + info.join('\n');
      } else {
            return "<p>" + header + "</p>" + "<ul><li>" + info.join('</li><li>') + "</li></ul>";
      }
}

// Go through all parameters and report unused ones
reportUnusedParameters()
{
      if (!this.debug) {
            return;
      }
      for (var key in this.par) {
            if (this.par.hasOwnProperty(key)) {
                  var p = this.par[key];
                  if (!p.hasOwnProperty('used') && !p.ignore_used) {
                        console.criticalln("Error:Unused parameter: " + p.name);
                  }
            }
      }
}

}   /* AutoIntegrateGlobal*/

#endif // AUTOINTEGRATEGLOBAL_JS
