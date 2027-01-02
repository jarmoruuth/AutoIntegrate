/*
      AutoIntegrate Engine.

This is the main processing module for AutoIntegrate script.

Interface functions, see at the end of the module. Main entry 
point is autointegrateProcessingEngine.

Copyright (c) 2018-2026 Jarmo Ruuth.

Crop to common area code

      Copyright (c) 2022 Jean-Marc Lugrin.

Window name prefix and icon location code

      Copyright (c) 2021 rob pfile.

PreviewControl module

      Copyright (C) 2013, Andres del Pozo

The following copyright notice is for Linear Defect Detection

   Copyright (c) 2019 Vicent Peris (OAUV). All Rights Reserved.

The following copyright notice is for routines this.applyAutoSTF and this.applySTF:

   Copyright (c) 2003-2020 Pleiades Astrophoto S.L. All Rights Reserved.

The following condition apply for routines this.applyAutoSTF, this.applySTF and 
Linear Defect Detection:

   Redistribution and use in both source and binary forms, with or without
   modification, is permitted provided that the following conditions are met:
   
   1. All redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
   
   2. All redistributions in binary form must reproduce the above copyright
      notice, this list of conditions and the following disclaimer in the
      documentation and/or other materials provided with the distribution.
   
   3. Neither the names "PixInsight" and "Pleiades Astrophoto", nor the names
      of their contributors, may be used to endorse or promote products derived
      from this software without specific prior written permission. For written
      permission, please contact info@pixinsight.com.
  
   4. All products derived from this software, in any form whatsoever, must
      reproduce the following acknowledgment in the end-user documentation
      and/or other materials provided with the product:
  
      "This product is based on software from the PixInsight project, developed
      by Pleiades Astrophoto and its contributors (https://pixinsight.com/)."
   
      Alternatively, if that is where third-party acknowledgments normally
      appear, this acknowledgment must be reproduced in the product itself.
  
   THIS SOFTWARE IS PROVIDED BY PLEIADES ASTROPHOTO AND ITS CONTRIBUTORS
   "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
   TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
   PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL PLEIADES ASTROPHOTO OR ITS
   CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
   EXEMPLARY OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, BUSINESS
   INTERRUPTION; PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; AND LOSS OF USE,
   DATA OR PROFITS) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
   CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
   ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
   POSSIBILITY OF SUCH DAMAGE.

This product is based on software from the PixInsight project, developed
by Pleiades Astrophoto and its contributors (https://pixinsight.com/).

*/

/* 
      Some functions that are main steps during the processing.
      - autointegrateProcessingEngine
      - this.createChannelImages - create channel images, or find existing ones for AutoContinue
      - this.mapLRGBchannels
            - customMapping - create RGB in case there are narrowband images
      - combineRGBimage - used in case of LRGB processing
*/

#ifndef AUTOINTEGRATEENGINE_JS
#define AUTOINTEGRATEENGINE_JS

#include "AutoIntegrateVeraLuxHMS.js"
#include "AutoIntegrateImageSolver.js"
#include "AutoIntegrateEnhancementsEngine.js"
#include "AutoIntegrateSPCCFilters.js"

class AutoIntegrateEngine extends Object
{

constructor(global, util, flowchart) {

      super();

      this.global = global;
      this.util = util;
      this.flowchart = flowchart;

#ifdef AUTOINTEGRATE_STANDALONE
      this.autointegrateLDD = null;
#else
      this.autointegrateLDD = new AutoIntegrateLDD(this.util);
#endif

      this.gui = null;
      this.par = this.global.par;
      this.ppar = this.global.ppar;

      this.veralux = new AutoIntegrateVeraLuxHMS(this.global.debug);
      this.spccFilters = new AutoIntegrateSPCCFilters();
      this.calibrate = new AutoIntegrateCalibrate(this.global, this.util, this.flowchart, this);
      this.imageSolver = new AutoIntegrateImageSolver(this.global, this.util, this.flowchart, this);
      this.enhancements = new AutoIntegrateEnhancementsEngine(this.global, this.util, this.flowchart, this);


      // Copy of files from this.global object
      this.lightFileNames = null;
      this.darkFileNames = null;
      this.biasFileNames = null;
      this.flatdarkFileNames = null;
      this.flatFileNames = null;

      this.standalone_narrowband_mappings = null;

      this.selectiveColor = null;

      this.ssweight_set = false;
      this.H_in_R_channel = false;
      this.is_luminance_images = false;    // Do we have luminance files from autocontinue or FITS
      this.autocontinue_error = null;      // reason why AutoContinue was not started, shown to the user
      this.autocontinue_prefix = "";       // prefix used to find base files for autocontinue

      this.crop_truncate_amount = null;       // used when cropping channel images
      this.crop_lowClipImageName = null;      // integrated image used to calculate this.crop_truncate_amount
      this.crop_lowClipImage_changed = false; // changed flag for saving to disk
      this.batch_warning = null;              // warning added to all images in multiple mappings
      this.batch_crop_info_name = null;       // crop information image used by the first palette in multiple mappings

      this.save_processed_images = true;     // save processed L+RGB images to disk while they still are linear

      this.crop_suggestion_txt = "Adjust crop parameters, or adjust the crop manually and run again using AutoContinue."; 

      this.enhancementsApply = false;

      this.firstDateFileInfo = null;
      this.lastDateFileInfo = null;

      this.medianFWHM = null;
      this.image_quality = null;    // Last ImageAnalysis results, see recordImageQuality

      // Decisions made by Auto options during processing, see addAutoDecision.
      // Printed at the end of processing and saved to the final image history.
      this.auto_decisions = [];

      // Flowchart operation names used for Auto choices that are decided during
      // processing. When decided, operations are renamed to the selected operation.
      this.autoColorCalibrationName = "Auto color calibration";
      this.autoStretchingName = "Auto stretching";
      this.autoDrizzleName = "Auto drizzle";
      this.autoLocalNormalizationName = "Auto local normalization";
      this.auto_ln_channels = [];             // integration names using Auto local normalization
      this.auto_spcc_failed_node = null;      // flowchart operation of failed Auto SPCC, see runSPCC
      this.auto_spcc_decision = "color calibration";  // Auto decision name for Auto SPCC fallback
      this.rgb_stars_auto_spcc_done = false;  // RGB stars image was color calibrated using Auto SPCC

      // List of images used in processing
      // Images is an array of objects with properties (see init_images):
      //   images : array of image ids
      //   best_image: image id
      //   best_ssweight: ssweight value
      //   exptime: exposure time
      this.L_images = [];
      this.R_images = [];
      this.G_images = [];
      this.B_images = [];
      this.H_images = [];
      this.S_images = [];
      this.O_images = [];
      this.C_images = [];

      this.astrobin_info = null; // Astrobin info for the generating CSV information

      // SPCC parameters that may be changed with spcc_auto_narrowband
      // so they are used from here.
      this.spcc_params = {
            wavelengths: [],        // R, G, B
            bandhwidths: [],        // R, G, B
            white_reference: "",
            narrowband_mode: false
      };

      this.process_narrowband = false;

      this.logfname = null;
      this.alignedFiles = null;

      /* Variable used during processing images.
      */
      this.mask_win = null;
      this.mask_win_id = null;
      this.star_mask_win = null;
      this.star_mask_win_id = null;
      this.star_fix_mask_win = null;
      this.star_fix_mask_win_id = null;

      this.RGB_win = null;
      this.RGB_win_id = null;
      this.L_processed_id = null;
      this.L_processed_HT_win = null;
      this.L_processed_HT_id = null;
      this.RGB_processed_id = null;

      this.is_color_files = false;    // Are we processing color/OSC files
      this.is_rgb_files = false;
      this.is_narrowband_files = false;
      this.channels_extracted = false;          // true if channel files are extracted from color/OSC files
      this.preprocessed_images = null;

      this.save_id_list = []; // list of images to save to disk

      this.luminance_id = null;      // These are working images and copies of 
      this.red_id = null;            // original integrated images
      this.green_id = null;
      this.blue_id = null;

      this.luminance_crop_id = null; // Not used for now, use Save cropped images

      this.L_id = null;                     // Original integrated images
      this.R_id = null;                     // We make copies of these images during processing
      this.G_id = null;
      this.B_id = null;
      this.H_id = null;
      this.S_id = null;
      this.O_id = null;
      this.RGB_color_id = null;              // Integrated RGB from OSC/DSLR data

      this.RGBHa_H_enhanced_info = {  // Ha RGB image info
                                    nb_channel_id: null,    // Enhanced Ha channel image id
                                    starless: false, 
                                    mapping_done: false
                              };    

      this.iconized_image_ids = [];        // Random images that are iconized at the end of processing
      this.iconized_debug_image_ids = [];  // Random images that are iconized or closed at the end of processing

      this.RGB_stars_win = null;           // linear combined RGB/narrowband/OSC stars
      this.RGB_stars_win_HT = null;        // stretched/non-linear RGB stars win
      this.RGB_stars_channel_ids = [];     // linear RGB channel star image ids

      // Local copies of parameter that may be changed during processing
      this.local_RGB_stars = false;
      this.local_narrowband_mapping = "";
      this.local_L_mapping = "";
      this.local_R_mapping = "";
      this.local_G_mapping = "";
      this.local_B_mapping = "";
      this.local_image_stretching = "";
      this.image_stretching_auto = false;
      this.sky_analysis_decided = false;
      this.sky_analysis_planned_stretching = null;
      this.flowchart_light_file_counts = {};    // original number of light files for each filter when generating flowchart
      this.local_debayer_pattern = "";
      this.local_RGBHa_prepare_method = "";
      this.local_RGBHa_combine_method = "";

      this.script_start_time = null;

      this.L_GC_start_win = null;           // Gradient corrected and integrated start images for AutoContinue
      this.R_GC_start_win = null;
      this.G_GC_start_win = null;
      this.B_GC_start_win = null;
      this.H_GC_start_win = null;
      this.S_GC_start_win = null;
      this.O_GC_start_win = null;
      this.RGB_GC_start_win = null;

      this.L_HT_start_win = null;           // HT images for AutoContinue
      this.RGB_HT_start_win = null;

      this.final_win = null;
      this.linear_fit_rerefence_id = null;

      this.stepno = 1;

      this.retval = {
            ERROR : 0,
            SUCCESS : 1,
            INCOMPLETE: 2
      };

      this.channels = {
            L: 0,
            R: 1,
            G: 2,
            B: 3,
            H: 4,
            S: 5,
            O: 6,
            C: 7
      };

} // constructor

/* Set optional GUI object to update GUI components.
 */
setGUI(aigui) {
      this.gui = aigui;
}

imageIsLinear(window, median = null, stdDev = null) 
{
      let view = window.mainView;
      let image = view.image;

      // Calculate basic statistics
      if (median == null || stdDev == null) {
            median = image.median();
            stdDev = image.stdDev();
      }

      // Make a very basic determination of linearity
      if (median < 0.1 && stdDev < 0.05) {
            console.writeln("Image is linear, median: ", median, " stdDev: ", stdDev);
            return true;
      } else {
            console.writeln("Image is not linear, median: ", median, " stdDev: ", stdDev);
            return false;
      }
}

// Binning value for this.par.fast_mode
getFastModeBinning(imgWin)
{
      switch (this.par.fast_mode_opt.val) {
            case 'Subset':
                  // Use full image size
                  return 1;
            case 'S':
                  // Use smallest image size
                  // Longest side of image should be at most 2048
                  var image_size = Math.max(imgWin.mainView.image.width, imgWin.mainView.image.height);
                  break;
            case 'M':
                  // Use medium image size
                  // Shortest side of image should be at most 2048
                  var image_size = Math.min(imgWin.mainView.image.width, imgWin.mainView.image.height);
                  break;
            default:
                  this.util.throwFatalError("getFastModeBinning, unknown fast_mode_opt " + this.par.fast_mode_opt.val);
                  break;
      }
      var binning = 1;
      var binned_size = image_size;
      while (binned_size > 2048) {
            binning++;
            binned_size = image_size / binning;
      }
      return binning;
}

// Filtering for this.par.fast_mode
filterFilesForFastMode(fileNames, auto_continue, filetype)
{
      if (fileNames == null || fileNames.length == 0) {
            return fileNames;
      }
      if (auto_continue) {
            return fileNames;
      } else if (this.par.fast_mode.val && this.par.fast_mode_opt.val == 'Subset') {
            // Use a subset of light files with full image size. Calibration
            // files are not changed so master files use all files.
            if (filetype != this.global.pages.LIGHTS) {
                  return fileNames;
            }
            // For each filter, get 10%, or at least 10 images
            return this.pickLightFiles(fileNames, (len) => Math.max(10, Math.floor(len / 10)), "Fast mode subset");
      } else if (this.par.fast_mode.val) {
            // Get a subset of images for fast mode
            var original_len = fileNames.length;
            switch (filetype) {
                  case this.global.pages.FLATS:
                  case this.global.pages.FLAT_DARKS:
                  case this.global.pages.LIGHTS:
                        // For each filter, get 10%, or at least 3 images from the list
                        var fast_mode_filtered_files = this.getFilterFiles(fileNames, filetype, '');
                        var allfilesarr = fast_mode_filtered_files.allfilesarr;
                        fileNames = [];
                        for (var i = 0; i < allfilesarr.length; i++) {
                              if (allfilesarr[i].files.length == 0) {
                                    continue;
                              }
                              console.writeln("filterFilesForFastMode, " + allfilesarr[i].filter);
                              var len = allfilesarr[i].files.length;
                              var cnt = Math.max(3, Math.floor(len / 10));
                              var nth = Math.max(1, Math.floor(len / cnt));
                              for (var j = 0; j < cnt; j++) {
                                    if (j * nth < allfilesarr[i].files.length) {
                                          fileNames[fileNames.length] = allfilesarr[i].files[j * nth].name;
                                    }
                              }
                        }
                        break;
                  default:
                        // Get 10%, or at least 3 images from the list
                        fileNames = fileNames.slice(0, Math.max(3, Math.floor(fileNames.length / 10)));
                        break;
            }

            console.writeln("filterFilesForFastMode, original files " + original_len + ", filtered files " + fileNames.length);

            // Calculate binning to use smaller images
            console.writeln("filterFilesForFastMode, read image " + fileNames[0] + " to get binning");
            this.util.closeOneWindowById("AutoIntegrateFastModeTemp");
            var imgWin = this.util.openImageWindowFromFile(fileNames[0], false, true);
            imgWin.mainView.id = "AutoIntegrateFastModeTemp";
            var binning = this.getFastModeBinning(imgWin);
            this.util.closeOneWindow(imgWin);
            console.writeln("filterFilesForFastMode, binning " + binning);

            if (binning > 1) {
                  fileNames = this.runBinningOnFiles(fileNames, 2, binning, null, null, "_fb" + binning);
            }
            return fileNames;
      } else {
            return fileNames;
      }
}

// Limit the number of light files to this.global.max_lights_per_filter
// for each filter. Files are picked evenly from the whole list so they
// cover the whole session. Used to make test runs faster without changing
// image size like fast mode does.
limitLightFiles(fileNames, auto_continue)
{
      if (fileNames == null || fileNames.length == 0 || auto_continue || this.global.max_lights_per_filter <= 0) {
            return fileNames;
      }
      var max_files = this.global.max_lights_per_filter;
      return this.pickLightFiles(fileNames, (len) => max_files, "Limit lights");
}

// Pick a subset of light files for each filter. Function count_func gets
// the number of files for a filter and returns the number of files to use.
// Files are picked evenly from the whole list so they cover the whole session.
// User selected reference images are always included in the subset.
pickLightFiles(fileNames, count_func, txt)
{
      var original_len = fileNames.length;
      var filtered_files = this.getFilterFiles(fileNames, this.global.pages.LIGHTS, '');
      var allfilesarr = filtered_files.allfilesarr;
      var picked_files = [];
      for (var i = 0; i < allfilesarr.length; i++) {
            var files = allfilesarr[i].files;
            if (files.length == 0) {
                  continue;
            }
            var cnt = Math.min(count_func(files.length), files.length);
            var picked_indexes = [];
            for (var j = 0; j < cnt; j++) {
                  picked_indexes.push(Math.floor(j * files.length / cnt));
            }
            // Replace the nearest picked file with the user selected reference image
            for (var j = 0; j < this.global.user_selected_reference_image.length; j++) {
                  var refImage = this.global.user_selected_reference_image[j][0];
                  var ref_index = files.findIndex((f) => this.util.compareReferenceFileNames(refImage, f.name, ''));
                  if (ref_index < 0 || picked_indexes.indexOf(ref_index) >= 0) {
                        continue;
                  }
                  var nearest = 0;
                  for (var k = 1; k < picked_indexes.length; k++) {
                        if (Math.abs(picked_indexes[k] - ref_index) < Math.abs(picked_indexes[nearest] - ref_index)) {
                              nearest = k;
                        }
                  }
                  console.writeln("pickLightFiles, include user selected reference image " + refImage);
                  picked_indexes[nearest] = ref_index;
            }
            for (var j = 0; j < picked_indexes.length; j++) {
                  picked_files.push(files[picked_indexes[j]].name);
            }
            this.util.addProcessingStep(txt + ", filter " + allfilesarr[i].filter + ", using " + cnt + " of " + files.length + " files");
      }
      console.writeln("pickLightFiles, " + txt + ", original files " + original_len + ", picked files " + picked_files.length);
      return picked_files;
}

// Filter files for this.global.get_flowchart_data.
// (Binning skipped for now: and use IntegerResample to make files really small.)
flowchartFilterFiles(fileNames, filetype)
{
      if (filetype == this.global.pages.FLATS) {
            console.writeln("flowchartFilterFiles, " + fileNames.length + " flats");
            var stop_on_image = 1;  // Pick two flats for each channel
      } else if (filetype == this.global.pages.FLAT_DARKS) {
            console.writeln("flowchartFilterFiles, " + fileNames.length + " flat darks");
            var stop_on_image = 1;  // Pick two flat darks for each channel
      } else if (filetype == this.global.pages.LIGHTS) {
            console.writeln("flowchartFilterFiles, " + fileNames.length + " lights");
            var stop_on_image = 0;  // Pick one light for each channel
      } else {
            this.util.throwFatalError("flowchartFilterFiles, unknown filetype " + filetype);
      }
      console.flush();

      var flowchar_filtered_files = this.getFilterFiles(fileNames, filetype, '', true);
      var allfilesarr = flowchar_filtered_files.allfilesarr;
      var newFileNames = [];
      var renamedFileNames = [];
      var maxsize = Math.max(flowchar_filtered_files.maxwidth, flowchar_filtered_files.maxheigth);

      if (filetype == this.global.pages.LIGHTS) {
            this.flowchart_light_file_counts = {};
      }

      // Pick first files for each channel, one file per exposure time group
      console.writeln("flowchartFilterFiles, " + allfilesarr.length + " channels");
      console.flush();
      for (var i = 0; i < allfilesarr.length; i++) {
            console.writeln("flowchartFilterFiles, " + allfilesarr[i].filter + ", " + allfilesarr[i].files.length);
            if (filetype == this.global.pages.LIGHTS) {
                  this.flowchart_light_file_counts[allfilesarr[i].filter] = allfilesarr[i].files.length;
            }
            var exptimeGroups = this.calibrate.groupLightsByExposureTime(allfilesarr[i].files);
            for (var eg = 0; eg < exptimeGroups.length; eg++) {
                  for (var j = 0; j < exptimeGroups[eg].files.length; j++) {
                        var name = exptimeGroups[eg].files[j].name;
                        console.writeln("flowchartFilterFiles, " + allfilesarr[i].filter + ", " + exptimeGroups[eg].exptime + "s, " + name);
                        newFileNames[newFileNames.length] = name;
                        if (j == stop_on_image) {
                              break;
                        }
                  }
            }
      }
      if (0) {
            console.writeln("flowchartFilterFiles, maxsize " + maxsize);
            var binning = 1;
            var binned_size = maxsize;
            while (binned_size > 1024) {
                  binning++;
                  binned_size = maxsize / binning;
            }
            console.writeln("flowchartFilterFiles, binning " + binning);

            // Shrink the files and write renamed files to disk
            newFileNames = this.runBinningOnFiles(newFileNames, 2, binning, null, renamedFileNames, "");
      }
      return newFileNames;
}

// Open a file as the integrated image for the flowchart run. A light file can be plate
// solved but an integrated image is not, so the astrometric solution is removed. Otherwise
// steps that run only on an unsolved image, like ImageSolver before MultiscaleGradientCorrection,
// would be missing from the flowchart. Keep it when the file itself is used without integration.
flowchartNewIntegrationImage(fileName, targetImageName, keepAstrometricSolution = false)
{
      targetImageName = this.util.mapBadWindowNameChars(targetImageName);
      console.writeln("flowchartNewIntegrationImage: " + fileName + ", " + targetImageName);
      // read image file
      var imgWin = this.util.openImageWindowFromFile(fileName, true);
      if (imgWin == null) {
            var viewname = this.util.ensure_win_prefix((this.util.mapBadWindowNameChars(File.extractName(fileName))));
            console.writeln("flowchartNewIntegrationImage, cannot open image file " + fileName + ", trying to find view " + viewname);
            imgWin = this.util.findWindow(viewname);
      }
      if (imgWin == null) {
            this.util.throwFatalError("flowchartNewIntegrationImage, cannot open image file " + fileName);
      }
      // rename image
      console.writeln("flowchartNewIntegrationImage, rename " + imgWin.mainView.id + " to " + targetImageName);
      imgWin.mainView.id = targetImageName;
      if (imgWin.mainView.id != targetImageName) {
            /* Name was already in use, for example when windows are left from a failed
             * run. Use the name we actually got so that the image can be found later.
             */
            console.writeln("flowchartNewIntegrationImage, name " + targetImageName + " was in use, using " + imgWin.mainView.id);
            targetImageName = imgWin.mainView.id;
      }
      /* Keep track of the window so that it is closed after the flowchart run. */
      this.global.flowchartWindows[this.global.flowchartWindows.length] = targetImageName;

      if (!keepAstrometricSolution && imgWin.astrometricSolutionSummary().length > 0) {
            console.writeln("flowchartNewIntegrationImage, clear astrometric solution from " + targetImageName);
            imgWin.clearAstrometricSolution();
      }

      // Do binning to ensure we work on small images
      console.writeln("flowchartNewIntegrationImage, binning " + targetImageName);
      var minsize = Math.min(imgWin.mainView.image.width, imgWin.mainView.image.height);
      var binning = 1;
      var binned_size = minsize;
      while (binned_size > 1024) {
            binning++;
            binned_size = minsize / binning;
      }
      console.writeln("flowchartNewIntegrationImage, binning " + binning);
      this.runBinning(imgWin, binning);

      return targetImageName;
}

flowchartNewImage(imgWin, targetImageName)
{
      console.writeln("flowchartNewImage: " + targetImageName);

      // copy image file
      this.util.copyWindow(imgWin, this.util.ensure_win_prefix(targetImageName));

      return targetImageName;
}

flowchartUpdated()
{
      if (this.par.flowchart_debug.val) console.writeln("flowchartUpdated");
      if (this.gui) {
            this.gui.flowchartUpdated();
      }
}


guiSetTreeBoxNodeSsweight(node, filename, ssweight, filename_postfix)
{
      if (this.gui) {
            this.gui.setTreeBoxSsweight(node, filename, ssweight, filename_postfix);
      }
}

guiUpdatePreviewWin(imgWin)
{
      if (this.gui) {
            this.gui.updatePreviewWin(imgWin);
      }
}

guiUpdatePreviewId(id)
{
      if (this.gui) {
            this.gui.updatePreviewId(id);
      }
}

guiUpdatePreviewFilename(filename, run_autostf = false)
{
      if (this.gui) {
            this.gui.updatePreviewFilename(filename, run_autostf);
      }
}

targetTypeToStretching(targetType)
{
      if (targetType == 'Galaxy' ||
          targetType == 'Star cluster'
      ) {
            // MultiscaleAdaptiveStretch gives better results than Masked Stretch.
            // In test mode Masked Stretch is used so test results stay the same.
            if (!this.global.testmode && this.global.image_stretching_values.indexOf('MultiscaleAdaptiveStretch') != -1) {
                  return 'MultiscaleAdaptiveStretch';
            }
            return 'Masked Stretch';
      } else if (targetType == 'Nebula') {
            return 'Auto STF';
      } else {
            return null;
      }
}

// Analyze how much of the image is dark sky background. Image is divided into a
// grid of tiles and the median of each tile is calculated, averaged over channels.
// Background level is a low percentile of the tile medians and noise is estimated
// from the darkest tiles. A tile is sky if its median is close to the background
// level compared to the noise. Sky fraction is the share of sky tiles.
// Outermost tiles are skipped to avoid stacking edges, and tiles in the DBE
// exclusion areas are skipped. Comparison is relative to the image noise so the
// analysis works both on linear and stretched images.
// Returns null if the image is too small.
analyzeSkyFraction(win)
{
      const grid = 32;                    // tiles in each direction
      const background_percentile = 0.10; // tile median percentile used as background level
      const noise_percentile = 0.25;      // darkest tiles used for noise estimate
      const sky_limits = [ 0.5, 1, 2 ];   // sky tile limits in noise units, logged for comparison

      var image = win.mainView.image;
      var tileWidth = Math.floor(image.width / grid);
      var tileHeight = Math.floor(image.height / grid);
      if (tileWidth < 4 || tileHeight < 4) {
            console.writeln("analyzeSkyFraction: image " + image.width + "x" + image.height + " is too small");
            return null;
      }
      var nchannels = image.numberOfChannels;
      var polygons = this.util.getScaledExclusionAreas(this.global.exclusion_areas, win).polygons;

      var tiles = [];
      var rect = new Rect(0, 0, tileWidth, tileHeight);
      for (var ty = 1; ty < grid - 1; ty++) {
            for (var tx = 1; tx < grid - 1; tx++) {
                  var x = tx * tileWidth;
                  var y = ty * tileHeight;
                  if (polygons.length > 0 && this.isPointExcluded(x + tileWidth / 2, y + tileHeight / 2, polygons)) {
                        continue;
                  }
                  rect.moveTo(x, y);
                  var median = 0;
                  var mad = 0;
                  for (var c = 0; c < nchannels; c++) {
                        var channel_median = image.median(rect, c, c);
                        median += channel_median;
                        // MAD( [center[, rect[, firstChannel[, lastChannel]]]] ), center is the tile median
                        mad += image.MAD(channel_median, rect, c, c);
                  }
                  // u and v are tile center coordinates scaled to range -1..1
                  tiles.push({ median: median / nchannels, mad: mad / nchannels,
                               u: 2 * (x + tileWidth / 2) / image.width - 1,
                               v: 2 * (y + tileHeight / 2) / image.height - 1 });
            }
            if (ty % 10 == 0) {
                  this.checkCancel();
            }
      }
      if (tiles.length == 0) {
            console.writeln("analyzeSkyFraction: no tiles to analyze");
            return null;
      }

      var medians = tiles.map((t) => t.median).sort((a, b) => a - b);
      var background = medians[Math.floor(background_percentile * (medians.length - 1))];
      var noise_limit = medians[Math.floor(noise_percentile * (medians.length - 1))];
      var dark_mads = tiles.filter((t) => t.median <= noise_limit).map((t) => t.mad);
      var noise = this.calculateMedian(dark_mads) * 1.4826;
      var image_median = this.calculateMedian(medians);

      var fractions = [];
      for (var i = 0; i < sky_limits.length; i++) {
            var limit = background + sky_limits[i] * noise;
            var nsky = 0;
            for (var j = 0; j < medians.length; j++) {
                  if (medians[j] <= limit) {
                        nsky++;
                  }
            }
            fractions.push({ limit: sky_limits[i], fraction: nsky / medians.length });
      }

      return {
            tiles: tiles.length,
            background: background,
            noise: noise,
            median: image_median,
            // Distance of the median tile from the background in noise units
            median_snr: noise > 0 ? (image_median - background) / noise : 0,
            fractions: fractions,
            model: this.analyzeSkyModel(tiles)
      };
}

// Fit plane z = a + b*u + c*v to points { u, v, median } using least squares.
// Returns { a, b, c } or null if the fit fails.
fitPlane(points)
{
      var n = points.length;
      var su = 0, sv = 0, suu = 0, svv = 0, suv = 0, sz = 0, suz = 0, svz = 0;
      for (var i = 0; i < n; i++) {
            var p = points[i];
            su += p.u;
            sv += p.v;
            suu += p.u * p.u;
            svv += p.v * p.v;
            suv += p.u * p.v;
            sz += p.median;
            suz += p.u * p.median;
            svz += p.v * p.median;
      }
      // Solve normal equations using Cramer's rule
      var det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
                      - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
                      + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      var m = [ [ n, su, sv ], [ su, suu, suv ], [ sv, suv, svv ] ];
      var rhs = [ sz, suz, svz ];
      var det = det3(m);
      if (Math.abs(det) < 1e-12) {
            return null;
      }
      var coef = [];
      for (var col = 0; col < 3; col++) {
            var mc = m.map((row, r) => row.map((val, c) => c == col ? rhs[r] : val));
            coef.push(det3(mc) / det);
      }
      return { a: coef[0], b: coef[1], c: coef[2] };
}

// Gradient tolerant sky analysis. Sky background is modeled as a plane fitted
// to tile medians. The fit starts from the darkest tiles and iteratively takes
// in all tiles that are close to the plane, tiles above the plane are signal.
// Scatter of the sky tiles around the plane is used as the noise scale instead
// of the pixel noise, so gradients and integrated images with very low pixel
// noise do not make sky tiles look like signal.
// Returns null if the model cannot be fitted.
analyzeSkyModel(tiles)
{
      const start_fraction = 0.25;        // fit starts from the darkest tiles
      const fit_limit = 2;                // tiles within this many scatter units are used in the fit
      const low_limit = 5;                // tiles far below the plane are defects, not sky
      const max_iterations = 10;
      const sky_limits = [ 1, 2, 3 ];     // sky tile limits in scatter units, logged for comparison

      var sorted = tiles.slice().sort((a, b) => a.median - b.median);
      var sky = sorted.slice(0, Math.max(3, Math.floor(start_fraction * sorted.length)));
      var plane = null;
      var center = 0;
      var scatter = 0;
      var iterations = 0;
      // First fit on the darkest tiles, used to detect if the fit creeps up into the target
      var initial_level = null;
      var initial_scatter = null;
      var contrast = null;
      for (iterations = 1; iterations <= max_iterations; iterations++) {
            plane = this.fitPlane(sky);
            if (plane == null) {
                  return null;
            }
            for (var i = 0; i < tiles.length; i++) {
                  tiles[i].residual = tiles[i].median - (plane.a + plane.b * tiles[i].u + plane.c * tiles[i].v);
            }
            var sky_residuals = sky.map((t) => t.residual);
            center = this.calculateMedian(sky_residuals);
            scatter = 1.4826 * this.calculateMedian(sky_residuals.map((r) => Math.abs(r - center)));
            if (scatter <= 0) {
                  return null;
            }
            if (initial_level == null) {
                  initial_level = plane.a + center;
                  initial_scatter = scatter;
                  // Contrast is calculated against the first fit, it is on the darkest
                  // tiles so it removes gradients but does not creep up into the target
                  contrast = this.skyModelContrast(tiles.map((t) => t.residual));
            }
            var new_sky = tiles.filter((t) => t.residual - center <= fit_limit * scatter && t.residual - center >= -low_limit * scatter);
            var changed = new_sky.length != sky.length || new_sky.some((t, i) => t !== sky[i]);
            sky = new_sky;
            if (!changed || sky.length < 3) {
                  break;
            }
      }

      var fractions = [];
      for (var i = 0; i < sky_limits.length; i++) {
            var nsky = tiles.filter((t) => t.residual - center <= sky_limits[i] * scatter).length;
            fractions.push({ limit: sky_limits[i], fraction: nsky / tiles.length });
      }
      var residuals = tiles.map((t) => (t.residual - center) / scatter);
      return {
            fractions: fractions,
            scatter: scatter,
            level: plane.a,
            // Change of the sky level from image center to edge, relative to sky level
            gradient: plane.a != 0 ? Math.sqrt(plane.b * plane.b + plane.c * plane.c) / Math.abs(plane.a) : 0,
            // Distance of the median tile from the sky model in scatter units
            median_tile: this.calculateMedian(residuals),
            iterations: Math.min(iterations, max_iterations),
            // How much the sky level rose from the first fit, in units of the first fit scatter
            plane_rise: (plane.a + center - initial_level) / initial_scatter,
            // Final scatter compared to the first fit scatter
            scatter_growth: scatter / initial_scatter,
            contrast: contrast
      };
}

// Contrast of tile values, used to find out if the image has a small and bright
// target like a galaxy, star cluster or bright nebula, or if it looks flat like
// a frame filling or dark nebula.
// contrast is (p99 - p50) / (p50 - p10) of tile values, high values mean
// a bright target on a flat background.
// bright_area is the fraction of tiles above the middle point between p50 and p99,
// small values mean the bright part is compact.
// faint_area is the fraction of tiles above 10% of the way from p50 to p99,
// large values may mean a large faint target like a low surface brightness galaxy.
skyModelContrast(values)
{
      var sorted = values.slice().sort((a, b) => a - b);
      var percentile = (p) => sorted[Math.floor(p * (sorted.length - 1))];
      var p10 = percentile(0.10);
      var p50 = percentile(0.50);
      var p99 = percentile(0.99);
      var bright_limit = p50 + 0.5 * (p99 - p50);
      var faint_limit = p50 + 0.1 * (p99 - p50);
      return {
            contrast: p50 > p10 ? (p99 - p50) / (p50 - p10) : 0,
            bright_area: sorted.filter((v) => v > bright_limit).length / sorted.length,
            faint_area: sorted.filter((v) => v > faint_limit).length / sorted.length
      };
}

// Analyze the image and log which stretching method Auto would select.
// Decision is based on contrast: an image with a small and bright target like
// a galaxy, star cluster or bright nebula has a high contrast and uses
// MultiscaleAdaptiveStretch. An image that looks flat like a frame filling or
// dark nebula has a low contrast and uses Auto STF.
// MultiscaleAdaptiveStretch also needs a minimum bright area, a few bright
// stars in a star field can give a high contrast with a very small bright area.
// If image statistics are degenerate, for example noise is zero in a clipped
// image, the analysis is not reliable and Auto STF is used.
// Other measures are logged for comparison while testing.
// Returns the analysis result with the suggested method, or null.
autoStretchingAnalysis(win, selected_stretching)
{
      const min_contrast = 10;            // MultiscaleAdaptiveStretch needs at least this contrast
      const min_bright_area = 0.015;      // MultiscaleAdaptiveStretch needs at least this bright area
      const sky_limit = 1;                // sky tile limit in noise units, logged for comparison
      const min_sky_fraction = 0.25;      // sky fraction limit, logged for comparison

      var start_time = Date.now();
      var res = this.analyzeSkyFraction(win);
      if (res == null) {
            return null;
      }
      var sky_fraction = res.fractions.find((f) => f.limit == sky_limit).fraction;
      res.sky_fraction = sky_fraction;
      var m = res.model;
      // Degenerate statistics, for example many identical pixel values in a clipped image
      // give zero or almost zero noise
      var unreliable = res.noise <= res.background * 1e-5 || m == null || m.scatter <= res.noise * 1e-3;
      if (m != null && m.contrast != null && !unreliable) {
            res.suggestion = m.contrast.contrast >= min_contrast && m.contrast.bright_area >= min_bright_area ? 'MultiscaleAdaptiveStretch' : 'Auto STF';
      } else {
            // Sky model fit failed or statistics are not reliable, use the default
            res.suggestion = 'Auto STF';
      }

      console.noteln("Auto stretching analysis on " + win.mainView.id + ": " +
                     (m != null && m.contrast != null ? "contrast " + m.contrast.contrast.toFixed(1) : "contrast not available") +
                     ", limit " + min_contrast + ", would select " + res.suggestion +
                     (selected_stretching != null ? (this.image_stretching_auto ? ", Auto selected " : ", explicitly selected ") + selected_stretching : ""));
      if (m != null && m.contrast != null) {
            console.noteln("  bright area " + (m.contrast.bright_area * 100).toFixed(1) + "%, limit " + (min_bright_area * 100).toFixed(1) + "%" +
                           ", faint area " + (m.contrast.faint_area * 100).toFixed(1) + "%");
      }
      if (unreliable) {
            console.warningln("  image statistics are not reliable (noise " + res.noise.toExponential(3) +
                              (m != null ? ", scatter " + m.scatter.toExponential(3) : "") + "), using Auto STF");
      }

      var fraction_txt = res.fractions.map((f) => f.limit + " noise " + Math.round(f.fraction * 100) + "%").join(", ");
      console.noteln("  sky fraction " + Math.round(sky_fraction * 100) + "% (" + fraction_txt + "), limit " + Math.round(min_sky_fraction * 100) + "%" +
                     ", would select " + (sky_fraction >= min_sky_fraction ? 'MultiscaleAdaptiveStretch' : 'Auto STF'));
      console.noteln("  background " + res.background.toExponential(3) + ", noise " + res.noise.toExponential(3) +
                     ", median tile " + res.median_snr.toFixed(1) + " noise above background, " + res.tiles + " tiles" +
                     ", linear " + this.imageIsLinear(win) + ", " + (Date.now() - start_time) / 1000 + " sec");
      if (m != null) {
            var model_fraction = m.fractions.find((f) => f.limit == 2).fraction;
            var model_txt = m.fractions.map((f) => f.limit + " scatter " + Math.round(f.fraction * 100) + "%").join(", ");
            console.noteln("  sky model: sky fraction " + Math.round(model_fraction * 100) + "% (" + model_txt + ")" +
                           ", would select " + (model_fraction >= min_sky_fraction ? 'MultiscaleAdaptiveStretch' : 'Auto STF'));
            console.noteln("  sky model: scatter " + m.scatter.toExponential(3) + " (" + (res.noise > 0 ? (m.scatter / res.noise).toFixed(2) : "-") + " noise)" +
                           ", gradient " + (m.gradient * 100).toFixed(1) + "%, median tile " + m.median_tile.toFixed(1) + " scatter above sky model" +
                           ", " + m.iterations + " iterations");
            console.noteln("  sky model: plane rise " + m.plane_rise.toFixed(1) + " initial scatter" +
                           ", scatter growth " + m.scatter_growth.toFixed(2) + "x");
      } else {
            console.noteln("  sky model: fit failed");
      }
      return res;
}

// Select image stretching method using sky analysis. Used when image stretching
// is Auto and Auto stretching uses sky analysis option is set. Analysis is used only
// with target types Default and Nebula, with other target types the target type
// selects the method. Analysis is always logged, also when stretching method
// is explicitly selected, to get test data for the analysis.
// Decision is made only once per run so all images use the same stretching method.
// The first main image that is stretched makes the decision. In LRGB processing the
// luminance image is stretched first so it is used. Later calls only log the analysis.
// Returns the stretching method to use.
skyAnalysisStretching(win, image_stretching)
{
#ifdef AUTOINTEGRATE_STANDALONE
      return image_stretching;
#endif
      if (win == null) {
            return image_stretching;
      }
      var use_analysis = this.skyAnalysisSelectsStretching();
      var res = this.autoStretchingAnalysis(win, image_stretching);
      if (!use_analysis) {
            return image_stretching;
      }
      if (this.sky_analysis_decided) {
            console.writeln("  keeping " + image_stretching + " selected earlier by sky analysis");
            return image_stretching;
      }
      this.sky_analysis_decided = true;
      // Stretching method used when the flowchart was generated before processing
      this.sky_analysis_planned_stretching = image_stretching;
      if (res == null) {
            console.writeln("  sky analysis failed, using " + image_stretching);
            this.flowchart.flowchartRenameOperations(this.autoStretchingName, image_stretching);
            return image_stretching;
      }
      var stretching = res.suggestion;
      if (stretching == 'MultiscaleAdaptiveStretch' && this.global.image_stretching_values.indexOf('MultiscaleAdaptiveStretch') == -1) {
            stretching = 'Auto STF';
      }
      // This line is parsed by TestAutoIntegrate skyanalysis.py, keep the format
      console.noteln("Auto image stretching selected by sky analysis on " + win.mainView.id + ": " + stretching);
      var m = res.model;
      this.addAutoDecision("image stretching", stretching,
                           "sky analysis" +
                           (m != null && m.contrast != null ? ", contrast " + m.contrast.contrast.toFixed(1) +
                                                              ", bright area " + (m.contrast.bright_area * 100).toFixed(1) + "%"
                                                            : ", contrast not available"),
                           false);
      // Flowchart generated before processing does not run sky analysis and shows
      // Auto stretching, update it. Masks are stretched with the image stretching
      // method used before the decision, update also them.
      this.flowchart.flowchartRenameOperations(this.autoStretchingName, stretching);
      if (stretching != image_stretching) {
            this.flowchart.flowchartRenameOperations(image_stretching + ":mask", stretching + ":mask");
      }
      this.local_image_stretching = stretching;
      return stretching;
}

// True if image stretching method is selected by sky analysis during processing.
// Used when image stretching is Auto and Auto stretching uses sky analysis option
// is set, and only with target types Default and Nebula.
skyAnalysisSelectsStretching()
{
#ifdef AUTOINTEGRATE_STANDALONE
      return false;
#endif
      var target_type = this.par.target_type.val;
      return this.image_stretching_auto && this.par.stretching_sky_analysis.val && (target_type == 'Default' || target_type == 'Nebula');
}

// Resolve image stretching method. Auto is resolved to a stretching method,
// other values are explicit user choices and they are used as is.
// With Auto the target type selects the method if it is given. Otherwise
// MultiscaleAdaptiveStretch is used if available. In test mode Auto STF is
// used instead of MultiscaleAdaptiveStretch so test results stay the same.
resolveImageStretching()
{
      var stretching = this.par.image_stretching.val;
      if (this.global.force_auto_stretching && stretching != 'Auto') {
            console.writeln("Force Auto image stretching, ignore explicitly selected " + stretching);
            stretching = 'Auto';
      }
      // Remember if stretching method was selected automatically, used for sky analysis
      this.image_stretching_auto = (stretching == 'Auto');
      this.sky_analysis_decided = false;
      this.sky_analysis_planned_stretching = null;
      if (stretching != 'Auto') {
            return stretching;
      }
      var target_stretching = this.targetTypeToStretching(this.par.target_type.val);
      if (target_stretching != null) {
            stretching = target_stretching;
            this.addAutoDecision("image stretching", stretching, this.par.target_type.val + " target type");
      } else {
            if (!this.global.testmode && this.global.image_stretching_values.indexOf('MultiscaleAdaptiveStretch') != -1) {
                  stretching = 'MultiscaleAdaptiveStretch';
                  var reason = "default";
            } else {
                  stretching = 'Auto STF';
                  var reason = this.global.testmode ? "default in test mode" : "MultiscaleAdaptiveStretch not available";
            }
            this.addAutoDecision("image stretching", stretching, reason);
      }
      return stretching;
}

printImageInfo(images, name)
{
      if (images.images.length == 0) {
            return;
      }
      this.util.addProcessingStep("* " + name + " " + images.images.length + " data files *");
      this.util.addProcessingStep(name + " images best ssweight: "+images.best_ssweight);
      this.util.addProcessingStep(name + " images best image: "+images.best_image);
      this.util.addProcessingStep(name + " exptime: "+images.exptime);
}

winIsValid(w)
{
      return w != null;
}

checkWinFilePathForOutputDir(w)
{
      if (w.filePath) {
            this.util.setOutputRootDirFromImage(w.filePath);
      }
}

checkAutoCont(w)
{
      if (this.winIsValid(w))  {
            this.checkWinFilePathForOutputDir(w);
            return true;
      } else {
            return false;
      }
}


saveProcessedImage(id, save_id)
{
      if (id == null) {
            return;
      }

      if (!save_id.endsWith("_processed")) {
            // Replace _map or _map_pm to _processed
            if (save_id) {
                  save_id = save_id.replace(/_map.*/g, "_processed");
            } else {
                  save_id = id.replace(/_map.*/g, "_processed");
            }
            this.util.copyWindow(this.util.findWindow(id), save_id);
            this.global.processed_channel_images[this.global.processed_channel_images.length] = save_id;
      }

      console.writeln("Save processed image " + id + " as " + save_id);

      this.save_id_list.push([save_id, save_id]);
}

saveProcessedWindow(id, optional_save_id = null, optional_extension = ".xisf")
{
      if (id == null) {
            return null;
      }
      if (this.global.get_flowchart_data) {
            return null;
      }
      if (this.global.outputRootDir == "") {
            // Ask for a save location
            this.util.ensureDialogFilePath(optional_save_id ? optional_save_id : id);
            if (this.global.outputRootDir == "") {
                  this.util.addCriticalStatus("No output directory, cannot save image " + (optional_save_id ? optional_save_id : id));
                  return null;
            }
            var processedPath = this.global.outputRootDir;
      } else {
            var processedPath = this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir);
            this.util.ensureDir(processedPath);
      }
      var path = this.util.ensurePathEndSlash(processedPath);
      var uniquepart = this.util.getOptionalUniqueFilenamePart();

      var fname = this.util.saveWindowEx(path, id, uniquepart, optional_save_id, optional_extension);

      var image_win = this.util.findWindow(id);
      if (image_win == null) {
            this.util.throwFatalError("saveProcessedWindow:could not find image " + id);
      }
      var keyword = this.util.getKeywordValue(image_win, "AutoIntegrate");
      console.writeln("saveProcessedWindow, keyword " + keyword + ", id " + id + ", save_id " + optional_save_id + ", extension " + optional_extension);

      if (keyword == "finalimage" && !optional_save_id && optional_extension == ".xisf") {
            // Saving final image with default extension, check if we should save in other formats too
            if (this.par.save_final_image_tiff.val) {
                  // Save as TIFF, 16 bit
                  console.writeln("saveProcessedWindow:save as TIFF, 16 bit");
                  var tmp_win = this.util.copyWindow(image_win, id + "_savetmp");
                  if (tmp_win.bitsPerSample != 16) {
                        console.writeln("saveProcessedWindow:TIFF, set bits to 16");
                        tmp_win.setSampleFormat(16, false);
                  }
                  this.util.saveWindowEx(path, tmp_win.mainView.id, uniquepart, id, ".tif");
                  this.util.closeOneWindow(tmp_win);
            }
            if (this.par.save_final_image_jpg.val) {
                  // Save as JPG, 8 bit
                  var fname = path + id + uniquepart + ".jpg";
                  console.writeln("saveProcessedWindow:save as JPG, 8 bit, quality " + this.par.save_final_image_jpg_quality.val);
                  this.util.saveWindowAsJpg(image_win, fname, this.par.save_final_image_jpg_quality.val);
            }
      }
      return fname;
}

saveOutputWindow(id, save_id)
{
      console.writeln("saveOutputWindow, id " + id + " as " + save_id);

      if (id == null) {
            return null;
      }
      var path = this.global.outputRootDir;
      if (path == "") {
            this.util.addCriticalStatus("No output directory, cannot save image "+ id);
            return null;
      }

      this.util.copyWindow(this.util.findWindow(id), save_id);

      var outputPath = this.util.combinePath(path, this.global.AutoOutputDir);
      this.util.ensureDir(outputPath);

      var saved_name = this.util.saveWindowEx(this.util.ensurePathEndSlash(outputPath), save_id, this.util.getOptionalUniqueFilenamePart());

      this.util.closeOneWindowById(save_id);

      return saved_name;
}

saveMasterWindow(path, id)
{
      if (path == "") {
            this.util.throwFatalError("No output directory, cannot save image "+ id);
      }
      var masterDir = this.util.combinePath(path, this.global.AutoMasterDir);
      this.util.ensureDir(this.global.outputRootDir);
      this.util.ensureDir(masterDir);
      var fname = this.util.saveWindowEx(this.util.ensurePathEndSlash(masterDir), id, "");
      if (fname == null) {
            this.util.throwFatalError("Failed to save work image: " + this.util.ensurePathEndSlash(masterDir) + id);
      }
      return fname;
}

boolToInteger(b)
{
      return b == true ? 1 : 0;
}

// Check options for possible conflicting settings
// Nete that check_engine_processing does similar things a bit earlier
checkOptions()
{
      var intval = this.boolToInteger(this.par.remove_stars_before_stretch.val) + this.boolToInteger(this.par.remove_stars_channel.val) + 
                   this.boolToInteger(this.par.remove_stars_stretched.val) + this.boolToInteger(this.par.remove_stars_light.val);
      if (intval > 1) {
            this.util.throwFatalError("Only one remove stars option can be selected.")
      }
      if (this.par.remove_stars_light.val && this.local_RGB_stars) {
            this.util.throwFatalError("Remove stars light and RGB stars cannot be used together.");
      }
      if (this.par.enhancements_combine_stars.val && !this.par.enhancements_remove_stars.val) {
            this.util.throwFatalError("Enhancements combine stars cannot be used during processing if enhancements remove stars is not set.");
      }
      if (this.par.local_normalization.val && this.par.use_fastintegration.val) {
            this.util.throwFatalError("Local normalization and fast integration cannot be used together.");
      }
      if (this.isSPCCPossible()) {
            // SPCC may be used, check the value here so we do not fail after a long processing
            this.getSPCCLimitMagnitude();
      }
      if (this.isSPCCPossible() || this.par.solve_image.val || this.par.use_multiscalegradientcorrection.val) {
            // Image may be solved, check also these values here
            this.imageSolver.getUserFocalLength();
            this.imageSolver.getUserPixelSize();
      }
}

// Return true if SPCC is selected or it may be selected by Auto SPCC
isSPCCPossible()
{
      return !this.par.skip_color_calibration.val && !this.par.monochrome_image.val
             && (this.par.use_spcc.val || (this.par.auto_spcc.val && !this.autoOptionsDisabledInTestMode()));
}

// Warn if SPCC filter set does not match light files: mono RGB files with a filter set for
// color/OSC cameras, or color/OSC files with a mono filter set. Filter set may be left
// from earlier processing. Filter curves are used by SPCC, and by SpectrophotometricFluxCalibration
// that is run with MultiscaleGradientCorrection.
checkSPCCFilterSet(filtered_lights)
{
      if (this.global.get_flowchart_data || !(filtered_lights.rgb || filtered_lights.color_files)) {
            return;
      }
      if (!this.isSPCCPossible() && !this.par.use_multiscalegradientcorrection.val) {
            return;
      }
      // Filter set is null with Auto
      var filterSet = this.spccFilters.findByName(this.spccFilters.filterSets, this.par.spcc_filter_set.val);
      if (filterSet == null) {
            return;
      }
      if (filtered_lights.color_files && filterSet.mono) {
            this.util.addWarningStatus("SPCC filter set " + filterSet.name + " is for mono cameras but light files are color files. " +
                                       "Colors may be wrong. Set SPCC filter set to Auto or to an OSC filter set.");
      } else if (!filtered_lights.color_files && !filterSet.mono) {
            this.util.addWarningStatus("SPCC filter set " + filterSet.name + " is for color cameras but light files are mono RGB files. " +
                                       "Colors may be wrong. Set SPCC filter set to Auto or to a mono filter set.");
      }
}

// Get SPCC limit magnitude as a number, or null if it is Auto.
// An invalid value is a fatal error.
getSPCCLimitMagnitude()
{
      var txt = String(this.par.spcc_limit_magnitude.val).trim();
      if (txt.toUpperCase() == 'AUTO') {
            return null;
      }
      // Number does not accept extra characters like parseFloat, for example decimal comma in 12,5
      var limit_magnitude = txt == '' ? NaN : Number(txt);
      if (!isFinite(limit_magnitude)) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("Invalid SPCC limit magnitude '" + txt + "', it must be Auto or a number like 12.5");
      }
      return limit_magnitude;
}

setMaskChecked(imgWin, maskWin)
{
      try {
            imgWin.setMask(maskWin);
      } catch(err) {
            console.criticalln("setMask failed: " + err.toString());
            console.criticalln("Image:" + imgWin.mainView.id + ", mask:" + maskWin.mainView.id);
            console.criticalln("Maybe mask is from different data set, different image size/binning or different crop to common areas setting.");
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("Error setting the mask.");
      }
}

getChangedProcessingOptions()
{
      if (this.global.debug) console.writeln("getChangedProcessingOptions");
      var options = [];
      for (let x in this.par) {
            var param = this.par[x];
            if (this.global.isParameterChanged(param)) {
                  if (this.global.testmode && this.global.use_default_settings && param.skip_reset) {
                        // Do not save parameters we want to skip resetting in test mode with default settings
                        continue;
                  }
                  if (x == "image_stretching" && this.global.force_auto_stretching) {
                        // Show the value that is actually used, not the explicitly selected value
                        options[options.length] = [ param.name, "Auto (forced)" ];
                  } else {
                        options[options.length] = [ param.name, param.val ];
                  }
            }
      }
      if (this.global.debug) console.writeln("getChangedProcessingOptions:return options " + options.length);
      return options;
}

checkCancel()
{
      if (this.global.cancel_processing) {
            this.global.cancel_processing = false;
            // Remember cancel so Autorun does not continue after a canceled flowchart run
            this.global.processing_canceled = true;
            this.util.addProcessingStep("Processing canceled");
            this.util.throwFatalError("Processing canceled");
      }
}

copy_processed_image(imgWin, process_name)
{
      if (this.par.keep_processed_images.val 
          && imgWin 
          && !this.global.creating_mask
          && this.global.is_processing == this.global.processing_state.processing) 
      {
            // Copy window to new window with process name
            var copy_name = this.util.ensure_win_prefix(this.util.mapBadWindowNameChars(process_name) + "_" + imgWin.mainView.id);
            console.writeln("Copy processed image " + imgWin.mainView.id + " to " + copy_name);
            this.util.copyWindow(imgWin, copy_name);
      }
}

engine_end_process(node, imgWin = null, process_name = null, copy_image = true)
{
      if (this.global.debug) console.writeln("engine_end_process");
      if (node) {
            console.writeln("Process end " + node.txt);
            this.util.progressFileWrite("Process end " + node.txt);
            if (!this.global.get_flowchart_data) {
                  this.flowchart.flowchartOperationEnd(node);
            }
      }
      if (imgWin && this.global.is_processing == this.global.processing_state.processing) {
            if (this.global.testmode) {
                  this.global.testmode_log += process_name + "\n";
            }
            if (node && this.util.step_recorder != null) {
                  this.util.step_recorder.recordImage(node, imgWin.mainView.id);
                  if (/^(AutomaticBackgroundExtractor|DBE|GradientCorrection|MultiscaleGradientCorrection|LRGBCombination|ChannelCombination|PixelMath:combine RGB)/.test(node.txt)) {
                        // Milestones, integrated and stretched images are recorded separately
                        this.util.step_recorder.recordThumbnail(node, imgWin.mainView.id, false);
                  }
            }
            this.saveProcessingStepToImage(imgWin, "Step " + this.stepno + ": " + process_name);
            this.stepno++;
      }
      if (copy_image) {
            this.copy_processed_image(imgWin, process_name);
      }
      this.checkCancel();
}

extractHSchannels(sourceWindow)
{
      var P = new ChannelExtraction;
      P.colorSpace = ChannelExtraction.HSI;
      P.channels = [ // enabled, id
            [true,  ""],       // H
            [false, ""],       // S
            [false, ""]        // I
      ];
      P.sampleFormat = ChannelExtraction.SameAsSource;

      sourceWindow.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(sourceWindow.mainView);
      var hueWindow = ImageWindow.activeWindow;
      sourceWindow.mainView.endProcess();

      this.engine_end_process(null);

      var P = new ChannelExtraction;
      P.colorSpace = ChannelExtraction.HSI;
      P.channels = [ // enabled, id
            [false, ""],       // H
            [true,  ""],       // S
            [false, ""]        // I
      ];
      P.sampleFormat = ChannelExtraction.SameAsSource;

      sourceWindow.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(sourceWindow.mainView);
      var saturationWindow = ImageWindow.activeWindow;
      sourceWindow.mainView.endProcess();

      this.engine_end_process(null);

      return [ hueWindow , saturationWindow ];
}

extractIchannel(sourceWindow)
{
      var P = new ChannelExtraction;
      P.colorSpace = ChannelExtraction.HSI;
      P.channels = [ // enabled, id
            [false, ""],       // H
            [false, ""],       // S
            [true,  ""]        // I
      ];
      P.sampleFormat = ChannelExtraction.SameAsSource;

      sourceWindow.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(sourceWindow.mainView);
      var intensityWindow = ImageWindow.activeWindow;
      sourceWindow.mainView.endProcess();

      this.engine_end_process(null);

      return intensityWindow;
}

extractLchannel(sourceWindow, from_lights)
{
      if (this.global.debug) console.writeln("extractLchannel");
      var node = null;
      var P = new ChannelExtraction;
      P.colorSpace = ChannelExtraction.CIELab;
      P.channels = [ // enabled, id
            [true, ""],       // L
            [false, ""],      // a
            [false, ""]       // b
      ];
      P.sampleFormat = ChannelExtraction.SameAsSource;

      sourceWindow.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(sourceWindow.mainView);
      var targetWindow = ImageWindow.activeWindow;
      sourceWindow.mainView.endProcess();

      this.printAndSaveProcessValues(P, "", sourceWindow.mainView.id);
      this.engine_end_process(node);
      return targetWindow;
}

findHistogramPeak(win, channel = -1)
{
      var view = win.mainView;
	var histogramMatrix = view.computeOrFetchProperty("Histogram16");
      var maxcnt = parseInt(histogramMatrix.cols / 255);

      var peakValue = 0;
      var peakCol = 0;
      var cnt = 0;
      var colValue = 0;
      for (var col = 0; col < histogramMatrix.cols; col++) {
            if (channel >= 0) {
                  // get peak for a single channel/row
                  colValue = colValue + histogramMatrix.at(channel, col);
            } else {
                  // combine all channels
                  for (var row = 0; row < histogramMatrix.rows; row++) {
                        colValue = colValue + histogramMatrix.at(row, col);
                  }
            }
            if (cnt < maxcnt) {
                  cnt++;
            } else {
                  if (colValue > peakValue) {
                        peakValue = colValue;
                        peakCol = parseInt(col - maxcnt / 2);
                  }
                  cnt = 0;
                  colValue = 0;
            }
      }
      var normalizedPeakCol = peakCol / histogramMatrix.cols;
      console.writeln(this.channelText(channel) + " histogram peak is at " + normalizedPeakCol + " (value " + peakValue + ", col "+ peakCol + ", maxcol " + histogramMatrix.cols + ")");
      return { peakValue : peakValue, peakCol : peakCol, maxCol : histogramMatrix.cols, normalizedPeakCol :  normalizedPeakCol, maxRows : histogramMatrix.rows };
}

countPixels(histogramMatrix, row)
{
      var cnt = 0;
      for (var i = 0; i < histogramMatrix.cols; i++) {
            cnt += histogramMatrix.at(row, i);
      }
      // console.writeln("Pixel count for matrix row " + row + " is " + cnt);
      return cnt;
}

getAdjustPoint(win, perc, channel = -1)
{
      // Get image histogram
      var view = win.mainView;
	var histogramMatrix = view.computeOrFetchProperty("Histogram16");

      var pixelCount = 0;
      if (channel >= 0) {
            pixelCount += this.countPixels(histogramMatrix, channel);
      } else {
            // Count pixels for all channels
            console.writeln("getAdjustPoint, all channels, histogramMatrix.rows " + histogramMatrix.rows);
            for (var i = 0; i < histogramMatrix.rows; i++) {
                  pixelCount += this.countPixels(histogramMatrix, i);
            }
      }
      // console.writeln("Total pixel count for matrix is " + pixelCount);

      var adjustPoint = (perc / 100) * pixelCount;
      console.writeln("Adjust point pixel count " + adjustPoint + " (" + perc + "%)");

      // Adjust shadows
      var adjustCount = 0;
      for (var col = 0; col < histogramMatrix.cols; col++) {
            var coladjustCount = 0;
            if (channel >= 0) {
                  coladjustCount += histogramMatrix.at(channel, col)
            } else {
                  for (var row = 0; row < histogramMatrix.rows; row++) {
                        coladjustCount += histogramMatrix.at(row, col)
                  }
            }
            adjustCount += coladjustCount;
            // if (adjustCount > adjustPoint && col != 0 && coladjustCount > 0) {
            if (adjustCount > adjustPoint && coladjustCount > 0) {
                  adjustCount = adjustCount - coladjustCount;
                  break;
            }
      }
      var normalizedAdjustPoint = col / histogramMatrix.cols;
      console.writeln(this.channelText(channel) + " normalized adjust value is " + normalizedAdjustPoint + ", pixel count " + adjustCount + ", col " + col);

      return { normalizedAdjustPoint : normalizedAdjustPoint, rows : histogramMatrix.rows, adjustCount : adjustCount };
}

adjustShadows(win, perc)
{
      console.writeln("Adjust " + perc + "% of shadows from image " + win.mainView.id);

      var node = this.flowchart.flowchartOperation("Adjust shadows");
      if (this.global.get_flowchart_data) {
            return;
      }

      this.printImageStatistics(win);

      var P = this.runAdjustShadowsTransformation(win, perc);

      this.printAndSaveProcessValues(P, "shadows");
      this.engine_end_process(node, win, "HistogramTransformation:adjust shadows");

      this.printImageStatistics(win);
}

// Clip perc percentage of shadows using HistogramTransformation, returns the process
runAdjustShadowsTransformation(win, perc)
{
      var view = win.mainView;

      var adjust = this.getAdjustPoint(win, perc, -1);
      var normalizedAdjustPoint = adjust.normalizedAdjustPoint;

      var P = new HistogramTransformation;
      if (adjust.rows == 1) {
            P.H = [ // c0, m, c1, r0, r1
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000],
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000],
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000],
                  [normalizedAdjustPoint, 0.50000000, 1.00000000, 0.00000000, 1.00000000],  // luminance
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
            ];
      } else {
            P.H = [ // c0, m, c1, r0, r1
                  [normalizedAdjustPoint, 0.50000000, 1.00000000, 0.00000000, 1.00000000],   // R
                  [normalizedAdjustPoint, 0.50000000, 1.00000000, 0.00000000, 1.00000000],   // G
                  [normalizedAdjustPoint, 0.50000000, 1.00000000, 0.00000000, 1.00000000],   // B
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000],  // luminance
                  [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
            ];
      }
      view.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(view, false);

      view.endProcess();

      return P;
}

channelText(channel)
{
      switch (channel) {
            case 0:
                  return 'Red';
            case 1:
                  return 'Green';
            case 2:
                  return 'Blue';
            case -1:
                  return 'All';
            default:
                  this.util.throwFatalError("Invalid channel value: " + channel);
                  return 'unknown';
      }
}

// Find symmetry point as percentage of clipped pixels
findSymmetryPoint(win, perc, channel = -1)
{
      console.writeln(this.channelText(channel) + ", findSymmetryPoint at " + perc + "% of shadows from image " + win.mainView.id);

      // Get image histogram
      var view = win.mainView;
	var histogramMatrix = view.computeOrFetchProperty("Histogram16");

      var pixelCount = 0;
      if (channel >= 0) {
            pixelCount += this.countPixels(histogramMatrix, channel);
      } else {
            // Count pixels for each row
            for (var i = 0; i < histogramMatrix.rows; i++) {
                  pixelCount += this.countPixels(histogramMatrix, i);
            }
      }

      var maxClip = (perc / 100) * pixelCount;

      // Find symmetry point as percentage of pixels on the left side of the histogram
      var clipCount = 0;
      for (var col = 0; col < histogramMatrix.cols; col++) {
            if (channel >= 0) {
                  clipCount += histogramMatrix.at(channel, col)
            } else {
                  for (var row = 0; row < histogramMatrix.rows; row++) {
                        clipCount += histogramMatrix.at(row, col);
                  }
            }
            if (clipCount > maxClip) {
                  break;
            }
      }
      if (col > 0) {
            col = col - 1;
      }
      var normalizedAdjustPoint = col / histogramMatrix.cols;
      console.writeln(this.channelText(channel) + " symmetry point is " + normalizedAdjustPoint);

      return normalizedAdjustPoint;
}

newMaskWindow(sourceWindow, name, allow_duplicate_name, clip_shadows_more)
{
      var targetWindow;

      if (this.par.enhancements_force_new_mask.val) {
            // Close old mask window if exists
            this.util.closeOneWindowById(name);
      }

      if (sourceWindow.mainView.image.colorSpace != ColorSpace.Gray) {
            /* If we have color files we extract lightness component and
               use it as a mask.
            */
            this.util.addProcessingStepAndStatusInfo("Create mask by extracting lightness component from color image " + sourceWindow.mainView.id);

            targetWindow = this.extractLchannel(sourceWindow);

            if (this.par.force_new_mask.val) {
                  this.util.closeOneWindowById(name);
            }
      
            this.util.windowRenameKeepifEx(targetWindow.mainView.id, name, true, allow_duplicate_name);
      } else {
            /* Default mask is the same as stretched image. */
            this.util.addProcessingStepAndStatusInfo("Create mask from image " + sourceWindow.mainView.id);
            targetWindow = this.util.copyWindowEx(sourceWindow, name, allow_duplicate_name);
      }

      // addMildBlur(targetWindow); Not sure if this actually helps

      targetWindow.show();

      if (clip_shadows_more) {
            this.autoContrast(targetWindow, 10, 99.9);
      } else if (!this.par.skip_mask_contrast.val) {
            this.autoContrast(targetWindow, 0.1, 99.9);
      }

      this.runMultiscaleLinearTransformReduceNoise(targetWindow, null, 3);

      return targetWindow;
}

// Create a hidden lightness mask window like newMaskWindow but without logging
// or showing the window. Used for live previews. Caller closes the window.
newHiddenLightnessMaskWindow(sourceWindow, name)
{
      var image = sourceWindow.mainView.image;
      var maskWin = new ImageWindow(image.width, image.height, 1, 32, true, false, name);
      var expression = image.colorSpace != ColorSpace.Gray ? "CIEL(" + sourceWindow.mainView.id + ")" : sourceWindow.mainView.id;
      this.runPixelMathExpressions(maskWin, [ expression ]);

      if (!this.par.skip_mask_contrast.val) {
            this.runPixelMathExpressions(maskWin, [ this.autoContrastExpression(maskWin, 0.1, 99.9) ]);
      }

      var P = this.noiseMild();
      maskWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(maskWin.mainView, false);
      maskWin.mainView.endProcess();

      return maskWin;
}

setNewMaskWindow(maskWin)
{
      if (maskWin != null && maskWin.isNull) {
            maskWin = null;
      }
      if (this.global.debug) console.writeln("setNewMaskWindow: " + (maskWin ? maskWin.mainView.id : "null"));
      if (this.mask_win == maskWin) {
            return;
      }
      if (this.mask_win != null && !this.mask_win.isClosed && this.mask_win.mainView != null
          && this.mask_win.mainView.id != 'range_mask')      // range_mask is created by the user, do not close it
      {
            if (this.global.debug) console.writeln("setNewMaskWindow: close old mask");
            this.util.closeOneWindow(this.mask_win);
      }
      this.mask_win = maskWin;
      if (maskWin != null) {
            this.mask_win_id = maskWin.mainView.id;
      } else {
            this.mask_win_id = null;
      }
      if (this.global.debug) console.writeln("setNewMaskWindow: new mask set to " + (maskWin ? maskWin.mainView.id : "null"));
}

maskIsCompatible(imgWin, maskWin)
{
      if (maskWin == null) {
            return null;
      }
      try {
            imgWin.setMask(maskWin);
            imgWin.removeMask();
      } catch(err) {
            maskWin = null;
      }
      return maskWin;
}

treeboxfilesToFilenames(treeboxfiles)
{
      var filenames = [];
      for (var i = 0; i < treeboxfiles.length; i++) {
            if (treeboxfiles[i][1]) {
                  // checked
                  filenames[filenames.length] = treeboxfiles[i][0];
            }
      }
      return filenames;
}

/* openImageFiles

Function to open image files, or Json file.      

*/
// In test mode a file dialog would stop the test run. Log an error instead
// and return true so the caller can stop processing.
fileDialogDisabledInTestMode(filetype)
{
      if (!this.global.testmode) {
            return false;
      }
      var txt = "No " + filetype + " files found, file dialog is disabled in test mode";
      console.criticalln("Error: " + txt);
      if (this.global.run_results.fatal_error == "") {
            this.global.run_results.fatal_error = txt;
      }
      return true;
}

// If images_only is true then a Json file is not accepted.
openImageFiles(filetype, lights_only, json_only, filetype_is_full_caption, images_only = false)
{
      if (this.fileDialogDisabledInTestMode(filetype)) {
            return null;
      }

      var ofd = new OpenFileDialog;

      ofd.multipleSelections = true;
      if (this.ppar.lastDir != "") {
            ofd.initialPath = this.ppar.lastDir;
      }
      if (filetype_is_full_caption) {
            ofd.caption = filetype;
      } else if (lights_only) {
            ofd.caption = "Select " + filetype + " files";
      } else if (json_only) {
            ofd.caption = "Select " + filetype + " File";
      } else {
            ofd.caption = "Select " + filetype + " Images, or Json File";
      }
      var fits_files = "*.fit *.fits *.fts";
      var raw_files = "*.3fr *.ari *.arw *.bay *.braw *.crw *.cr2 *.cr3 *.cap *.data *.dcs *.dcr *.dng " +
                      "*.drf *.eip *.erf *.fff *.gpr *.iiq *.k25 *.kdc *.mdc *.mef *.mos *.mrw *.nef *.nrw *.obm *.orf " +
                      "*.pef *.ptx *.pxn *.r3d *.raf *.raw *.rwl *.rw2 *.rwz *.sr2 *.srf *.srw *.tif *.x3f *.xisf";
      var image_files = fits_files + " " + raw_files;

      if (json_only) {
            ofd.filters = [
                  ["Json files", "*.json"],
                  ["All files", "*.*"]
            ];
      } else if (!this.par.select_all_files.val) {
            ofd.filters = [
                  ["Image files", image_files],
                  ["Json files", "*.json"],
                  ["All files", "*.*"]
            ];
      } else {
            ofd.filters = [
                  ["All files", "*.*"],
                  ["Json files", "*.json"],
                  ["Image files", image_files]
            ];
      }
      if (images_only) {
            ofd.filters = ofd.filters.filter((f) => f[1] != "*.json");
      }
      if (!ofd.execute()) {
            return null;
      }

      if (ofd.filePaths.length < 1) {
            return null;
      }
      if (images_only) {
            for (var i = 0; i < ofd.filePaths.length; i++) {
                  if (File.extractExtension(ofd.filePaths[i]).toLowerCase() == ".json") {
                        console.criticalln("Json file cannot be loaded here, select image files");
                        return null;
                  }
            }
      }
      this.util.saveLastDir(File.extractDrive(ofd.filePaths[0]) + File.extractDirectory(ofd.filePaths[0]));
      if (json_only) {
            // accept any single file selected
            if (ofd.filePaths.length != 1)  {
                  console.criticalln("Only one Json file can be loaded");
                  return null;
            }
            var is_json_file = true;
      } else {
            var is_json_file = (ofd.filePaths.length == 1 && File.extractExtension(ofd.filePaths[0]) == ".json");
      }
      if (is_json_file) {
            /* Read files from a json file.
             * If lights_only, return a simple file array of light files
             * If not lights_only, return treebox files for each page
             */
            var pagearray = this.util.readJsonFile(ofd.filePaths[0], lights_only);
            if (pagearray == null) {
                  return null;
            }
            if (lights_only) {
                  if (pagearray[this.global.pages.LIGHTS] == null) {
                        return null;
                  } else {
                        return this.treeboxfilesToFilenames(pagearray[this.global.pages.LIGHTS]);
                  }
            } else {
                  return pagearray;
            }
      } else if (!lights_only) {
            /* Returns a simple file array as the only array member
             */
            return [ ofd.filePaths ];
      } else {
            // return a simple file array
            return ofd.filePaths;
      }
}

openDirectoryFiles(filetype, file_filter, lights_only, filetype_is_full_caption, pageIndex)
{
      console.writeln("openDirectoryFiles: " + filetype + " " + file_filter);

      if (this.fileDialogDisabledInTestMode(filetype)) {
            return null;
      }

      var gdd = new GetDirectoryDialog;

      gdd.initialPath = this.ppar.lastDir;
      if (filetype_is_full_caption) {
            gdd.caption = filetype;
      } else {
            gdd.caption = "Select " + filetype + " files directory";
      }
      
      if (!gdd.execute()) {
            console.writeln("No directory selected");
            return null;
      }
      console.writeln("openDirectoryFiles: directory=" + gdd.directoryPath);

      if (file_filter.trim() < 1 ) {
            console.writeln("Empty filter");
            return null;
      }
      var file_filter_array = file_filter.split(" ");
      if (file_filter_array.length < 1) {
            console.writeln("No file filter given");
            return null;
      }

      var fileNames = [];
      for (var i = 0; i < file_filter_array.length; i++) {
            console.writeln("openDirectoryFiles: file_filter_array[" + i + "]=" + file_filter_array[i]);
            var filelist = File.searchDirectory(gdd.directoryPath + "/" + file_filter_array[i], true /*recursive*/ );
            fileNames = fileNames.concat(filelist);
      }
      if (fileNames.length < 1) {
            console.writeln("No '" + file_filter + "' files found in directory " + gdd.directoryPath);
            return null;
      }
      console.writeln("openDirectoryFiles: fileNames[0]=" + fileNames[0]);

      this.util.saveLastDir(gdd.directoryPath);

      if (pageIndex == this.global.pages.LIGHTS) {
            // If we opened lights files we save the directory
            // We may want to use it as outputRootDir
            console.writeln("openDirectoryFiles: save to openedLightsDirectories, directory=" + gdd.directoryPath);
            this.global.openedLightsDirectories.push(gdd.directoryPath);
      }

      if (lights_only) {
            return fileNames;
      } else {
            return [ fileNames ];
      }
}

findMin(arr, idx)
{
      var val = arr[0][idx];
      if (isNaN(val)) {
            val = 0;
      }
      var minval = val;
      for (var i = 1; i < arr.length; i++) {
            val = arr[i][idx];
            if (isNaN(val)) {
                  val = 0;
            }
            if (val < minval) {
                  minval = val;
            }
      }
      return minval;
}

findMax(arr, idx)
{
      var val = arr[0][idx];
      if (isNaN(val)) {
            val = 0;
      }
      var maxval = val;
      for (var i = 1; i < arr.length; i++) {
            val = arr[i][idx];
            if (isNaN(val)) {
                  val = 0;
            }
            if (val > maxval) {
                  maxval = val;
            }
      }
      return maxval;
}

updateBinningKeywords(imageWindow, binning_size)
{
      var newKeywords = [];
      var keywords = imageWindow.keywords;
      for (var i = 0; i < keywords.length; i++) {
            var keyword = keywords[i];
            if (keyword.name == 'NAXIS1' 
                || keyword.name == 'NAXIS2'
                || keyword.name == 'IMAGEW'
                || keyword.name == 'IMAGEH')
            {
                  var value = keyword.strippedValue.trim();
                  var naxis = parseInt(value);
                  var new_naxis = naxis / binning_size;
                  newKeywords[newKeywords.length] = new FITSKeyword(
                                                            keyword.name,
                                                            new_naxis.toFixed(0),
                                                            "");
            } else {
                  newKeywords[newKeywords.length] = keyword;
            }
      }
      imageWindow.keywords = newKeywords;
}

// Running PixelMath removes all keywords
// We make a copy of selected keywords that are
// put back to PixelMath generated image
getTargetFITSKeywordsForPixelmath(imageWindow)
{
      var oldKeywords = [];
      var keywords = imageWindow.keywords;
      for (var i = 0; i < keywords.length; i++) {
            var keyword = keywords[i];
            if (keyword.name != 'FILTER')  {
                  oldKeywords[oldKeywords.length] = keyword;
            }
      }
      return oldKeywords;
}

// put keywords to PixelMath generated image
setTargetFITSKeywordsForPixelmath(imageWindow, keywords)
{
      imageWindow.keywords = keywords;
}

copySelectedFITSKeywords(sourceWindow, targetWindow)
{
      var keywords = sourceWindow.keywords;
      var copiedKeywords = [];
      for (var i = 0; i < keywords.length; i++) {
            var keyword = keywords[i];
            if (keyword.name == 'AutoIntegrateDrizzle'
                || keyword.name == 'AutoIntegrateMEDFWHM'
                || keyword.name == 'AutoLinearfit'
                || keyword.name == 'AutoNBNormalization')
            {
                  // copy keyword
                  console.writeln("Copy keyword " + keyword.name + " to " + targetWindow.mainView.id);
                  copiedKeywords[copiedKeywords.length] = keyword;
            }
      }
      if (copiedKeywords.length > 0) {
            // Write keywords in a single operation, reading and writing
            // keywords is expensive.
            targetWindow.keywords = targetWindow.keywords.concat(copiedKeywords);
      }
}

setSSWEIGHTkeyword(imageWindow, SSWEIGHT) 
{
      var oldKeywords = this.util.filterKeywords(imageWindow, "SSWEIGHT");
      imageWindow.keywords = oldKeywords.concat([
         new FITSKeyword(
            "SSWEIGHT",
            SSWEIGHT.toFixed(10),
            "Image weight"
         )
      ]);
      this.ssweight_set = true;
}

setFinalImageKeyword(imageWindow)
{
      console.writeln("setFinalImageKeyword to " + imageWindow.mainView.id);
      var run_id = [];
      if (this.global.is_processing == this.global.processing_state.processing && !this.global.get_flowchart_data) {
            // Used to find the flowchart of the image when enhancements are applied later
            run_id.push({ name: "AutoIntegrateRunId",
                          value: this.script_start_time.toString(),
                          comment: "AutoIntegrate processing run" });
      }
      // Update version and final image keywords in a single operation,
      // reading and writing keywords is expensive.
      this.util.updateFITSKeywords(
            imageWindow,
            null,
            [ { name: "AutoIntegrate",
                value: "finalimage",
                comment: "AutoIntegrate processed final image" } ].concat(run_id),
            [ this.autoIntegrateVersionKeyword() ]);
}

/* Should info windows (AutoBackgroundModel) be closed at the end of processing.
 */
closeInfoWindowsAtEnd()
{
      return this.par.windows_at_end.val == 'Close info windows' ||
             this.keepIntegratedAndFinalImagesAtEnd() ||
             this.keepOnlyFinalImagesAtEnd();
}

/* Should all but the integrated and final images be closed at the end of processing.
 */
keepIntegratedAndFinalImagesAtEnd()
{
      return this.par.windows_at_end.val == 'Keep integrated and final images';
}

/* Should all but the final images be closed at the end of processing.
 */
keepOnlyFinalImagesAtEnd()
{
      return this.par.windows_at_end.val == 'Keep only final images';
}

/* Check if the image is one of the integrated channel images, like Integration_L
 * or Integration_RGB.
 */
isIntegratedImage(id)
{
      if (id == null) {
            return false;
      }
      var integrated_ids = [ this.L_id, this.R_id, this.G_id, this.B_id, this.H_id, this.S_id, this.O_id, this.RGB_color_id ];
      return integrated_ids.indexOf(id) != -1;
}

/* Check if the image is marked as a final image with the AutoIntegrate keyword.
 */
isFinalImage(id)
{
      var w = this.util.findWindow(id);
      if (w == null) {
            return false;
      }
      return this.util.getKeywordValue(w, "AutoIntegrate") == "finalimage";
}

/* Iconize an intermediate window at the end of processing. If only final
 * images, or only integrated and final images, are kept the window is closed
 * instead. Images marked as final images are never closed here.
 */
endProcessingIconizeAndKeywordif(id, show_image, find_prefix)
{
      var close_window = false;
      if (this.keepOnlyFinalImagesAtEnd()) {
            close_window = !this.isFinalImage(id);
      } else if (this.keepIntegratedAndFinalImagesAtEnd()) {
            close_window = !this.isFinalImage(id) && !this.isIntegratedImage(id);
      }
      if (close_window) {
            this.util.closeOneWindowById(id);
      } else {
            this.util.windowIconizeAndKeywordif(id, show_image, find_prefix);
      }
}

// Keyword for the AutoIntegrate version, added only if it is not already set
autoIntegrateVersionKeyword()
{
      return { name: "AutoIntegrateVersion",
               value: this.global.autointegrate_version,
               comment: "AutoIntegrate version" };
}

setAutoIntegrateVersionIfNeeded(imageWindow)
{
      if (!imageWindow) {
            return;
      }
      // Keywords are read only once and written only if the version
      // keyword is not already set.
      this.util.setFITSKeywordNoOverwrite(
            imageWindow,
            "AutoIntegrateVersion",
            this.global.autointegrate_version,
            "AutoIntegrate version");
}

getProcessingInfo()
{
      var header = [];
      var options = [];

      if (this.global.debug) console.writeln("getProcessingInfo");

      header.push("PixInsight version " + this.global.pixinsight_version_str);
      header.push(this.global.autointegrate_version);
      var d = new Date();
      header.push("Processing date " + d.toString());
      var processingOptions = this.getChangedProcessingOptions();
      if (processingOptions.length > 0) {
            header.push("Processing options:");
            for (var i = 0; i < processingOptions.length; i++) {
                  options.push(processingOptions[i][0] + ": " + processingOptions[i][1]);
            }
      } else {
            header.push("Using default processing options");
      }
      if (this.global.debug) console.writeln("getProcessingInfo:end");
      return { header : header, options : options };
}

// Run image integration for a channel and record a small image of the result
runChannelIntegration(channel_images, name)
{
      var id = this.runImageIntegration(channel_images, name, true);
      if (this.util.step_recorder != null) {
            this.util.step_recorder.recordIntegrationThumbnail(id);
      }
      return id;
}

// Information of the whole run that is saved with the flowchart
getFlowchartRunInfo()
{
      const channels = [ [ "L", this.L_images ], [ "R", this.R_images ], [ "G", this.G_images ], [ "B", this.B_images ],
                         [ "H", this.H_images ], [ "S", this.S_images ], [ "O", this.O_images ], [ "Color", this.C_images ] ];
      var run = {
            format_version: 1,      // Increase if the format is changed so that old data is not compatible
            autointegrate_version: this.global.autointegrate_version,
            pixinsight_version: this.global.pixinsight_version_str,
            run_id: String(this.script_start_time),       // same as AutoIntegrateRunId keyword in images
            date: (new Date()).toISOString(),
            target: this.par.target_name.val,
            options: this.getChangedProcessingOptions().map((option) => [ option[0], String(option[1]) ]),
            decisions: this.auto_decisions.slice(),
            channels_extracted: this.channels_extracted,  // true if all channels are from the same color images
            channels: []
      };
      for (var i = 0; i < channels.length; i++) {
            var images = channels[i][1];
            if (images && images.images && images.images.length > 0) {
                  run.channels.push({ name: channels[i][0], count: images.images.length, exptime: images.exptime });
            }
      }
      return run;
}

saveProcessingStepToImage(imageWindow, step)
{
      console.writeln("saveProcessingStepToImage to " + imageWindow.mainView.id + ", step " + step);
      // This is called after every processing step so we update the version
      // and the step keyword in a single operation. Reading and writing
      // keywords is expensive with a large number of keywords.
      this.util.updateFITSKeywords(
            imageWindow,
            [ { name: "HISTORY",
                value: step,
                comment: "AutoIntegrate processing" } ],
            null,
            [ this.autoIntegrateVersionKeyword() ]);
}

saveProcessingHistoryToImage(imageWindow) 
{
      console.writeln("saveProcessingHistoryToImage to " + imageWindow.mainView.id);
      var processing_info = this.getProcessingInfo();
      var keywords = [];
      for (var i = 0; i < processing_info.header.length; i++) {
            keywords[keywords.length] = {
                  name: "HISTORY",
                  value: processing_info.header[i],
                  comment: "AutoIntegrate processing info" };
      }
      for (var i = 0; i < processing_info.options.length; i++) {
            keywords[keywords.length] = {
                  name: "HISTORY",
                  value: processing_info.options[i],
                  comment: "AutoIntegrate processing option " + (i + 1) };
      }
      for (var i = 0; i < this.auto_decisions.length; i++) {
            keywords[keywords.length] = {
                  name: "HISTORY",
                  value: this.autoDecisionText(this.auto_decisions[i]),
                  comment: "AutoIntegrate auto decision " + (i + 1) };
      }
      // Update history and version keywords in a single operation,
      // reading and writing keywords is expensive.
      this.util.updateFITSKeywords(imageWindow, keywords, null, [ this.autoIntegrateVersionKeyword() ]);
      console.writeln("saveProcessingHistoryToImage completed");
}

saveEnhancementsHistoryToImage(imageWindow) 
{
      console.writeln("saveEnhancementsHistoryToImage to " + imageWindow.mainView.id);
      var enhancementscount = this.util.getKeywordValue(imageWindow, "AutoIntegrateEnhancementsCount");
      if (enhancementscount == null) {
            enhancementscount = 0;
      } else {
            enhancementscount = parseInt(enhancementscount);
      }
      var keywords = [];
      for (var i = 0; i < this.global.enhancements_info.length; i++) {
            keywords[keywords.length] = {
                  name: "HISTORY",
                  value: this.global.enhancements_info[i],
                  comment: "AutoIntegrate enhancements option " + (enhancementscount + i + 1) };
      }
      // Update history, count and version keywords in a single operation,
      // reading and writing keywords is expensive.
      this.util.updateFITSKeywords(
            imageWindow,
            keywords,
            [ { name: "AutoIntegrateEnhancementsCount",
                value: (enhancementscount + this.global.enhancements_info.length).toString(),
                comment: "AutoIntegrate enhancements step count" } ],
            [ this.autoIntegrateVersionKeyword() ]);
}

setDrizzleKeyword(imageWindow, val) 
{
      console.writeln("setDrizzleKeyword to " + val);
      this.util.setFITSKeyword(
            imageWindow,
            "AutoIntegrateDrizzle",
            val.toString(),
            "AutoIntegrate drizzle scale");
}

setMEDFWHMKeyword(imageWindow, val) 
{
      console.writeln("setMEDFWHMKeyword to " + val);
      this.util.setFITSKeyword(
            imageWindow,
            "AutoIntegrateMEDFWHM",
            val.toString(),
            "Median FWHM of images");
}

setImagetypKeyword(imageWindow, imagetype) 
{
      this.util.setFITSKeyword(
            imageWindow,
            "IMAGETYP",
            imagetype,
            "Type of image");
}

setFilterKeyword(imageWindow, value) 
{
      this.util.setFITSKeyword(
            imageWindow,
            "FILTER",
            value,
            "Filter used when taking the image");
}

writeImage(filePath, imageWindow) 
{
      var fileFormat = new FileFormat("XISF", false, true);
      if (fileFormat.isNull) {
            console.writeln("writeImage:FileFormat failed");
            return false;
      }
   
      var fileFormatInstance = new FileFormatInstance(fileFormat);
      if (fileFormatInstance.isNull) {
            console.writeln("writeImage:FileFormatInstance failed");
            return false;
      }
   
      if (!fileFormatInstance.create(filePath, "")) {
            console.writeln("writeImage:fileFormatInstance.create failed");
            return false;
      }

      // Keep the sample format of the image, without options the image is written as 16 bit integer
      var description = new ImageDescription;
      description.bitsPerSample = imageWindow.bitsPerSample;
      description.ieeefpSampleFormat = imageWindow.isFloatSample;
      if (!fileFormatInstance.setOptions(description)) {
            console.writeln("writeImage:fileFormatInstance.setOptions failed");
            return false;
      }

      fileFormatInstance.keywords = imageWindow.keywords;
      if (!fileFormatInstance.writeImage(imageWindow.mainView.image)) {
            console.writeln("writeImage:fileFormatInstance.writeImage failed");
            return false;
      }
   
      fileFormatInstance.close();
   
      return true;
}

filesForImageIntegration(fileNames)
{
      var images = [];
      for (var i = 0; i < fileNames.length; i++) {
            images[images.length] = [ true, fileNames[i], null, null ]; // [ enabled, path, drizzlePath, localNormalizationDataPath ];
      }
      return images;
}

filesForImageIntegrationFromFilearr(filearr)
{
      var images = [];
      for (var i = 0; i < filearr.length; i++) {
            images[images.length] = [ true, filearr[i].name, null, null ]; // [ enabled, path, drizzlePath, localNormalizationDataPath ];
      }
      return images;
}

fileNamesToEnabledPath(fileNames)
{
      var images = [];
      for (var i = 0; i < fileNames.length; i++) {
            images[images.length] = [ true, fileNames[i] ]; // [ enabled, path ];
      }
      return images;
}

fileNamesToEnabledPathSubframes(fileNames)
{
      var images = [];
      for (var i = 0; i < fileNames.length; i++) {
            images[images.length] = [ true, fileNames[i], "", "" ]; // frameEnabled, framePath, frameLocalNormalizationDataPath, frameDrizzleDataPath
      }
      return images;
}

fileNamesToEnabledPathFromFilearr(filearr)
{
      var images = [];
      for (var i = 0; i < filearr.length; i++) {
            images[images.length] = [ true, filearr[i].name ]; // [ enabled, path ];
      }
      return images;
}

fileNamesFromFilearr(filearr)
{
      var fileNames = [];
      for (var i = 0; i < filearr.length; i++) {
            fileNames[fileNames.length] = filearr[i].name;
      }
      return fileNames;
}

imagesEnabledPathToFileList(images)
{
      var fileNames = [];
      for (var i = 0; i < images.length; i++) {
            fileNames[fileNames.length] = images[i][1];
      }
      return fileNames;
}

// Group files based on telescope and resolution
getLDDgroups(fileNames)
{
      console.writeln("getLDDgroups");
      var groups = [];
      for (var i = 0; i < fileNames.length; i++) {
            var keywords = this.getFileKeywords(fileNames[i]);
            var groupname = "";
            var naxis1 = 0;
            for (var j = 0; j < keywords.length; j++) {
                  var value = keywords[j].strippedValue.trim();
                  switch (keywords[j].name) {
                        case "TELESCOP":
                              console.writeln("telescop=" + value);
                              if (groupname != "") {
                                    groupname = groupname + " ";
                              }
                              groupname = groupname + value;
                              break;
                        case "NAXIS1":
                              console.writeln("naxis1=" + value);
                              if (groupname != "") {
                                    groupname = groupname + " ";
                              }
                              groupname = groupname + value;
                              naxis1 = parseInt(value);
                              break;
                        default:
                              break;
                  }
            }
            for (var j = 0; j < groups.length; j++) {
                  if (groups[j].groupname == groupname) {
                        // found, add to existing group
                        groups[j].groupfiles[groups[j].groupfiles.length] = fileNames[i];
                        break;
                  }
            }
            if (j == groups.length) {
                  // not found, add a new group
                  console.writeln("getLDDgroups, add a new group " + groupname);
                  groups[groups.length] = { groupname: groupname, groupfiles: [ fileNames[i] ]};
            }
      }
      console.writeln("getLDDgroups found " + groups.length + " groups");
      return groups;
}

// Get row or col defect information
getDefects(LDD_win, detectColumns)
{
      if (detectColumns) {
            console.writeln("getDefects, column defects");
      } else {
            console.writeln("getDefects, row defects");
      }

      var detectPartialLines = true;
      var layersToRemove = 9;
      var rejectionLimit = 3;
      var detectionThreshold = 5;
      var partialLineDetectionThreshold = 5;
      var imageShift = 50;

      // detect line defects
      var detectedLines = this.autointegrateLDD.LDDEngine( LDD_win, detectColumns, detectPartialLines,
                                                          layersToRemove, rejectionLimit, imageShift,
                                                          detectionThreshold, partialLineDetectionThreshold );
      // Generate output for cosmetic correction
      console.writeln("getDefects, LDDOutput");
      var defects = this.autointegrateLDD.LDDOutput( detectColumns, detectedLines, detectionThreshold );

      return defects;
}

// Run ImageIntegration and then get row/col defects
getDefectInfo(fileNames, groupname)
{
      console.writeln("getDefectInfo, fileNames[0]=" + fileNames[0] + ", groupname=" + groupname);
      var LDD_images = this.init_images();
      for (var i = 0; i < fileNames.length; i++) {
            this.append_image_for_integrate(LDD_images.images, fileNames[i]);
      }
      // Run image integration as-is to make line defects more visible
      console.writeln("getDefectInfo, runImageIntegration");

      // groupname is null when there is only one group
      var flowchart_name = groupname ? "Fix linear defects " + groupname : "Fix linear defects";
      this.flowchart.flowchartParentBegin(flowchart_name);
      var LDD_id = this.runImageIntegration(LDD_images, "LDD", false, groupname ? "Group " + groupname : null);
      this.flowchart.flowchartParentEnd(flowchart_name);

      if (this.global.get_flowchart_data) {
            this.util.closeOneWindowById(LDD_id);
            return { ccFileNames: fileNames, ccDefects: [] };
      }

      var LDD_win = this.util.findWindow(LDD_id);
      var defects = [];

      if (this.par.fix_column_defects.val) {
            console.writeln("getDefectInfo, fix_column_defects");
            var colDefects = this.getDefects(LDD_win, true);
            defects = defects.concat(colDefects);
      }
      if (this.par.fix_row_defects.val) {
            console.writeln("getDefectInfo, fix_row_defects");
            var rowDefects = this.getDefects(LDD_win, false);
            defects = defects.concat(rowDefects);
      }

      this.util.closeOneWindowById(LDD_id);

      return { ccFileNames: fileNames, ccDefects: defects };
}

runLinearDefectDetection(fileNames)
{
      this.util.addProcessingStepAndStatusInfo("Run Linear Defect Detection");
      var node = this.flowchart.flowchartOperation("LinearDefectDetection");
      console.writeln("runLinearDefectDetection, fileNames[0]=" + fileNames[0]);

      var ccInfo = [];

      // Group images by telescope and resolution
      var LDD_groups = this.getLDDgroups(fileNames);

      if (LDD_groups.length > 4) {
            this.util.throwFatalError("too many LDD groups: " + LDD_groups.length);
      }

      // For each group, generate own defect information
      for (var i = 0; i < LDD_groups.length; i++) {
            console.writeln("runLinearDefectDetection, group " + i + ", " + LDD_groups[i].groupname);
            if (this.par.use_processed_files.val) {
                  for (var j = 0; j < this.global.LDDDefectInfo.length; j++) {
                        if (this.global.LDDDefectInfo[j].groupname == LDD_groups[i].groupname) {
                              // found existing defect info
                              console.writeln("Use existing defect info " + this.global.LDDDefectInfo[j].groupname);
                              break;
                        }
                  }
            }
            if (!this.par.use_processed_files.val || j == this.global.LDDDefectInfo.length) {
                  // generate new defect info
                  var ccGroupInfo = this.getDefectInfo(LDD_groups[i].groupfiles, LDD_groups.length > 1 ? LDD_groups[i].groupname : null);
                  if (!this.global.get_flowchart_data) {
                        this.global.LDDDefectInfo[this.global.LDDDefectInfo.length] = { groupname: LDD_groups[i].groupname, defects: ccGroupInfo.ccDefects }
                  }
            } else {
                  // use existing defect info
                  var ccGroupInfo = { ccFileNames: LDD_groups[i].groupfiles, ccDefects: this.global.LDDDefectInfo[j].defects };
            }
            ccInfo[ccInfo.length] = ccGroupInfo;
      }
      this.engine_end_process(node);

      return ccInfo;
}

addNewPostfixToFileName(fileName, postfix)
{
      return File.extractDrive(fileName) + File.extractDirectory(fileName) + File.extractName(fileName) + postfix + File.extractExtension(fileName);
}

generateNewFileName(fileName, outputdir, postfix, extension)
{
      return this.util.ensurePathEndSlash(outputdir) + File.extractName(fileName) + postfix + extension;
}

generateNewFileNames(oldFileNames, outputdir, postfix, extension)
{
      var newFileNames = [];

      console.writeln("generateNewFileNames, old " + oldFileNames[0]);

      for (var i = 0; i < oldFileNames.length; i++) {
            newFileNames[i] = this.generateNewFileName(oldFileNames[i], outputdir, postfix, extension);
      }

      console.writeln("generateNewFileNames, new " + newFileNames[0]);
      return newFileNames;
}

isLuminanceFile(filtered_files, filePath)
{
      var Lfiles = filtered_files.allfilesarr[this.channels.L].files;
      for (var i = 0; i < Lfiles.length; i++) {
            if (Lfiles[i].name == filePath) {
                  return true;
            }
      }
      return false;
}

getBinningPostfix()
{
      return '_b' + this.par.binning_resample.val;
}

// resample_val is scale factor to get the desired dimension
runResample(imageWindow, resample_val)
{
      console.writeln("runResample, imageWindow " + imageWindow.mainView.id + ", resample_val " + resample_val + "using Lanczos3");
      var P = new Resample;
      P.xSize = resample_val;
      P.ySize = resample_val;
      P.mode = Resample.RelativeDimensions;
      P.absoluteMode = Resample.ForceWidthAndHeight;
      P.xResolution = 72.000;
      P.yResolution = 72.000;
      P.metric = false;
      P.forceResolution = false;
      P.interpolation = Resample.Lanczos3;
      P.clampingThreshold = 0.30;
      P.smoothness = 1.50;
      P.gammaCorrection = false;
      P.noGUIMessages = true;

      imageWindow.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imageWindow.mainView, false);
      
      imageWindow.mainView.endProcess();
}

runBinning(imageWindow, resample_val)
{
      var P = new IntegerResample;
      P.zoomFactor = -resample_val;
      P.noGUIMessages = true;

      imageWindow.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imageWindow.mainView, false);
      
      imageWindow.mainView.endProcess();
}

// binning_values_index: 1 color, 2 = L + color (0 = None but not checked here)
runBinningOnFiles(fileNames, binning_values_index, resample_val, filtered_files, renamedFileNames, postfix)
{
      if (this.global.outputRootDir == "" || this.util.pathIsRelative(this.global.outputRootDir)) {
            /* Get path to current directory. */
            var outputRootDir = this.util.parseNewOutputDir(fileNames[0], this.global.outputRootDir);
            console.writeln("runBinningOnFiles, outputRootDir ", outputRootDir);
      } else {
            var outputRootDir = this.global.outputRootDir;
      }
      var newFileNames = [];
      var outputDir = outputRootDir + this.global.AutoOutputDir;
      var outputExtension = ".xisf";

      if (postfix == null) {
            postfix = this.getBinningPostfix();
      }
      
      console.writeln("runBinningOnFiles input[0] " + fileNames[0]);

      for (var i = 0; i < fileNames.length; i++) {
            var do_binning = true;
            if (binning_values_index == 1) {
                  // Binning is done only for color channels, check if this is luminance file
                  if (this.isLuminanceFile(filtered_files, fileNames[i])) {
                        do_binning = false;
                  }
            }
            if (do_binning) {
                  // Open source image window from a file
                  var imageWindows = ImageWindow.open(fileNames[i]);
                  if (!imageWindows || imageWindows.length == 0) {
                        this.util.throwFatalError("***runBinningOnFiles Error: imageWindows.length: " + imageWindows.length);
                  }
                  var imageWindow = imageWindows[0];
                  if (imageWindow == null) {
                        this.util.throwFatalError("***runBinningOnFiles Error: Can't read file: " + fileNames[i]);
                  }

                  this.runBinning(imageWindow, resample_val);

                  this.engine_end_process(null, imageWindow, "Binning", false);

                  this.updateBinningKeywords(imageWindow, resample_val);
            
                  if (renamedFileNames == null) {
                        var filePath = this.generateNewFileName(fileNames[i], outputDir, postfix, outputExtension);
                  } else {
                        var filePath = renamedFileNames[i];
                  }

                  // Save window
                  if (!this.writeImage(filePath, imageWindow)) {
                        this.util.throwFatalError("***runBinningOnFiles Error: Can't write output image: " + imageWindow.mainView.id + ", file: " + filePath);
                  }
                  // Close window
                  this.util.closeOneWindow(imageWindow);   
            } else {
                  // keep the old file name
                  var filePath = fileNames[i];
            }

            newFileNames[newFileNames.length] = filePath;
      }

      console.writeln("runBinningOnFiles output[0] " + newFileNames[0]);

      return newFileNames;
}

runBinningOnLights(fileNames, filtered_files)
{
      this.util.addStatusInfo("Do " + this.par.binning_resample.val + "x" + this.par.binning_resample.val + " binning using IntegerResample on light files");
      this.util.addProcessingStep("Do " + this.par.binning_resample.val + "x" + this.par.binning_resample.val + " binning using IntegerResample on light files, output *" + this.getBinningPostfix() + ".xisf");
      var node = this.flowchart.flowchartOperation("Binning");

      var newFileNames = this.runBinningOnFiles(fileNames, this.par.binning.val, this.par.binning_resample.val, filtered_files);

      this.engine_end_process(node);

      return newFileNames;
}

runGradientCorrectionOnLights(fileNames)
{
      var newFileNames = [];
      var outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
      var postfix = "_GC";
      var outputExtension = ".xisf";

      this.util.addProcessingStepAndStatusInfo("Run gradient correction on light files using " + this.getGradientCorrectionName());
      var node = this.flowchart.flowchartOperation(this.getGradientCorrectionName());

      if (this.global.get_flowchart_data) {
            return fileNames;
      }

      console.writeln("runGradientCorrectionOnLights output *" + postfix + ".xisf");
      console.writeln("runGradientCorrectionOnLights input[0] " + fileNames[0]);

      for (var i = 0; i < fileNames.length; i++) {
            // Open source image window from a file
            var imageWindows = ImageWindow.open(fileNames[i]);
            if (!imageWindows || imageWindows.length == 0) {
                  this.util.throwFatalError("*** runGradientCorrectionOnLights Error: imageWindows.length: " + imageWindows.length);
            }
            var imageWindow = imageWindows[0];
            if (imageWindow == null) {
                  this.util.throwFatalError("*** runGradientCorrectionOnLights Error: Can't read file: " + fileNames[i]);
            }
            
            // Run gradient correction which creates a new window with postfix extension

            var new_id = this.runGradientCorrectionEx(imageWindow, false, postfix, true);
            var new_win = this.util.findWindow(new_id);
            if (new_win == null) {
                  this.util.throwFatalError("*** runGradientCorrectionOnLights Error: could not find window: " + new_id);
            }
            
            // Source image window is not needed any more
            this.util.closeOneWindow(imageWindow);

            var filePath = this.generateNewFileName(fileNames[i], outputDir, postfix, outputExtension);

            // Save GC window
            if (!this.writeImage(filePath, new_win)) {
                  this.util.throwFatalError("*** runGradientCorrectionOnLights Error: Can't write output image: " + new_id);
            }
            // Close GC window
            this.util.closeOneWindow(new_win);

            newFileNames[newFileNames.length] = filePath;
      }

      console.writeln("runGradientCorrectionOnLights output[0] " + newFileNames[0]);

      this.engine_end_process(node);

      return newFileNames;
}

runCosmeticCorrection(fileNames, defects, color_images)
{
      if (defects && defects.length > 0) {
            this.util.addStatusInfo("Run CosmeticCorrection, number of line defects to fix is " + defects.length);
            this.util.addProcessingStep("Run CosmeticCorrection, output *_cc.xisf, number of line defects to fix is " + defects.length);
      } else {
            this.util.addStatusInfo("Run CosmeticCorrection");
            this.util.addProcessingStep("Run CosmeticCorrection, output *_cc.xisf, no line defects to fix");
      }
      console.writeln("fileNames[0] " + fileNames[0]);
      var node = this.flowchart.flowchartOperation("CosmeticCorrection");

      if (this.global.get_flowchart_data) {
            return fileNames;
      }

      var P = new CosmeticCorrection;
      P.targetFrames = this.fileNamesToEnabledPath(fileNames);
      P.overwrite = true;
      if (color_images && this.local_debayer_pattern != 'None') {
            P.cfa = true;
      } else {
            P.cfa = false;
      }
      P.outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
      P.useAutoDetect = true;
      P.hotAutoCheck = true;
      P.hotAutoValue = this.par.cosmetic_correction_hot_sigma.val;
      P.coldAutoCheck = true;
      P.coldAutoValue = this.par.cosmetic_correction_cold_sigma.val;
      if (defects.length > 0) {
            P.useDefectList = true;
            P.defects = defects; // [ defectEnabled, defectIsRow, defectAddress, defectIsRange, defectBegin, defectEnd ]
      } else {
            P.useDefectList = false;
            P.defects = [];
      }

      console.writeln("runCosmeticCorrection:executeGlobal");

      try {
            P.executeGlobal();
      } catch(err) {
            console.criticalln(err.toString());
            this.util.throwFatalError("CosmeticCorrection failed, maybe a problem in some of the files or in output directory´" + P.outputDir);
      }
      
      this.printAndSaveProcessValues(P);
      this.engine_end_process(node);

      fileNames = this.generateNewFileNames(fileNames, P.outputDir, P.postfix, P.outputExtension);
      console.writeln("runCosmeticCorrection output[0] " + fileNames[0]);

      return fileNames;
}

// Calculate mean and standard deviation of an array
getStandardDeviationAndMean(data)
{
      if (!Array.isArray(data) || data.length === 0) {
            console.criticalln("getStandardDeviationAndMean: Invalid input data");
            return { mean: 0, std: 0 };
      }
      const array = data.filter(x => !isNaN(x)); // Filter out NaN values
      if (array.length === 0) {
            console.criticalln("getStandardDeviationAndMean: No valid numbers in input data");
            return { mean: 0, std: 0 };
      }
      if (array.length === 1) {
            console.writeln("getStandardDeviationAndMean: Only one valid number in input data, returning mean and std as that number");
            return { mean: array[0], std: 0 };
      }
      // Calculate mean and standard deviation
      // Using the formula: mean = sum(x) / n, std = sqrt(sum((x - mean)^2) / n)
      // where n is the number of elements in the array
      array.sort((a, b) => a - b); // Sort the array to ensure correct calculations
      if (array[0] == array[array.length - 1]) {
            console.writeln("getStandardDeviationAndMean: All values are equal, returning mean and std as that value");
            return { mean: array[0], std: 0 };
      }
      // Calculate mean
      const arraySum = array.reduce((a, b) => a + b, 0);
      const mean = arraySum / array.length;
      // Calculate standard deviation
      const squaredDifferences = array.map(x => Math.pow(x - mean, 2));
      const variance = squaredDifferences.reduce((a, b) => a + b, 0) / array.length;
      const std = Math.sqrt(variance);
      // Return mean and standard deviation
      return { mean: mean, std: std };
}

findOutlierMinMax(measurements, indexvalue)
{
      if (this.par.outliers_method.val == 'IQR') {
            // Use IQR for filtering
            var values = measurements.concat();
      
            values.sort( function(a, b) {
                  let a0 = a[indexvalue];
                  let b0 = b[indexvalue];
                  if (isNaN(a0)) {
                        a0 = 0;
                  }
                  if (isNaN(b0)) {
                        b0 = 0;
                  }
                  return a0 - b0;
            });
      
            var q1 = values[Math.floor((values.length / 4))][indexvalue];
            var q3 = values[Math.ceil((values.length * (3 / 4)))][indexvalue];
            var iqr = q3 - q1;
      
            console.writeln("findOutlierMinMax q1 " + q1 + ", q3 " + q3 + ", iqr " + iqr);

            return { maxValue: q3 + iqr * 1.5, 
                     minValue: q1 - iqr * 1.5 };

      } else {
            // Use one or two sigma for filtering
            if (this.par.outliers_method.val == 'Two sigma') {
                  var sigma_count = 2;
            } else {
                  var sigma_count = 1;
            }
            var number_array = []
            for (var i = 0; i < measurements.length; i++) {
                  if (isNaN(measurements[i][indexvalue])) {
                        measurements[i][indexvalue] = 0;
                  }
                  number_array[number_array.length] = measurements[i][indexvalue];
            }
            var mean_std = this.getStandardDeviationAndMean(number_array);

            console.writeln("findOutlierMinMax mean " + mean_std.mean + ", std " + mean_std.std);

            return { maxValue: mean_std.mean + sigma_count * mean_std.std, 
                     minValue: mean_std.mean - sigma_count * mean_std.std };
      }
}

filterOutliers(measurements, name, index, do_filtering, fileindex, filtered_files)
{
      if (!do_filtering) {
            // console.writeln("Outliers are not filtered");
            return measurements;
      }

      if (measurements.length < 8) {
            console.criticalln("filterOutliers requires at last eight images, number of images is " + measurements.length);
            return measurements;
      }

      var type = this.getFilterLimitType(name);

      var minmax = this.findOutlierMinMax(measurements, index);

      console.writeln(name + " outliers min " + minmax.minValue + ", max " + minmax.maxValue);

      console.writeln("filterOutliers");

      var newMeasurements = [];
      for (var i = 0; i < measurements.length; i++) {
            if (isNaN(measurements[i][index])) {
                  console.writeln(name + " NaN value, setting zero value in file " + measurements[i][fileindex]);
                  measurements[i][index] = 0;
            }
            if ((type == 'min' || this.par.outliers_minmax.val) && measurements[i][index] < minmax.minValue) {
                  console.writeln(name + " below limit " + minmax.minValue + ", ignoring file " + measurements[i][fileindex]);
                  measurements[i].left_out = name + " outlier";
                  filtered_files[filtered_files.length] = measurements[i];
                  measurements[i][1] = false; // measurementEnabled
                  measurements[i][2] = 2;  // measurementLocked for metrics visualizer
            } else if ((type == 'max' || this.par.outliers_minmax.val) && measurements[i][index] > minmax.maxValue) {
                  console.writeln(name + " above limit " + minmax.maxValue + ", ignoring file " + measurements[i][fileindex]);
                  measurements[i].left_out = name + " outlier";
                  filtered_files[filtered_files.length] = measurements[i];
                  measurements[i][1] = false; // measurementEnabled
                  measurements[i][2] = 2;  // measurementLocked for metrics visualizer
            } else {
                  newMeasurements[newMeasurements.length] = measurements[i];
                  measurements[i][1] = true; // measurementEnabled
            }
      }
      this.util.addProcessingStep(name + " outliers filtered " + (measurements.length - newMeasurements.length) + " files");
      return newMeasurements;
}

filterLimit(measurements, name, index_info, limit_val, fileindex, filtered_files, ssweight_limit = false)
{
      var index = index_info[0];
      var filter_high = index_info[1];

      if (limit_val == 0) {
            return measurements;
      }

      console.writeln("filterLimit " + limit_val);

      var newMeasurements = [];
      for (var i = 0; i < measurements.length; i++) {
            if (isNaN(measurements[i][index])) {
                  measurements[i][index] = 0;
            }
            if (filter_high) {
                  var filter_out = measurements[i][index] > limit_val;
            } else {
                  var filter_out = measurements[i][index] < limit_val;
            }
            if (filter_out) {
                  console.writeln(name + " outside limit " + limit_val + ", ignoring file " + measurements[i][fileindex]);
                  measurements[i].left_out = name + " limit";
                  filtered_files[filtered_files.length] = measurements[i];
                  measurements[i][1] = false; // measurementEnabled
                  if (ssweight_limit) {
                        // If this is a SSWEIGHT limit, then measurementLocked is 1
                        measurements[i][2] = 1;  // measurementLocked for metrics visualizer
                  }
            } else {
                  newMeasurements[newMeasurements.length] = measurements[i];
                  measurements[i][1] = true; // measurementEnabled
            }
      }
      this.util.addProcessingStep(name + " limit filtered " + (measurements.length - newMeasurements.length) + " files");
      return newMeasurements;
}

getFilterValues(measurements, name)
{
      console.writeln("getFilterValues " + name);

      if (name == 'None') {
            return [];
      }
      var index_info = this.findFilterIndex(name);
      var index = index_info[0];
      var values = [];

      for (var i = 0; i < measurements.length; i++) {
            if (isNaN(measurements[i][index])) {
                  measurements[i][index] = 0;
            }
            values[values.length] = measurements[i][index];
      }
      return values;
}

// Get a boolean array of measurements that are filtered out
getMetricsFilteredOut(measurements, ssweight_limit = false)
{
      console.writeln("getMetricsFilteredOut");
      var filteredOut = [];
      var count = 0;
      for (var i = 0; i < measurements.length; i++) {
            if (ssweight_limit) {
                  if (measurements[i][1] == false && measurements[i][2] == 2) {
                        // measurementEnabled is false and measurementLocked is 2, 
                        // so this measurement is filtered out by outliers.
                        // Limits are checked by the metrics visualizer.
                        filteredOut[filteredOut.length] = true;
                        count++;
                  } else {
                        // measurementEnabled is true, so this measurement is not filtered out
                        filteredOut[filteredOut.length] = false;
                  }
            } else {
                  if (measurements[i][1] == false && measurements[i][2] != 0) {
                        // measurementEnabled is false and measurementLocked is non-zero, 
                        // so this measurement is filtered out by outliers or ssweight.
                        // Limits are checked by the metrics visualizer.
                        filteredOut[filteredOut.length] = true;
                        count++;
                  } else {
                        // measurementEnabled is true, so this measurement is not filtered out
                        filteredOut[filteredOut.length] = false;
                  }
            }
      }
      console.writeln("getMetricsFilteredOut, filtered out " + count + " measurements");
      return filteredOut;
}

// Returns true if the filter is high limit, false if low limit
// name is the filter name, e.g. 'FWHM', 'Eccentricity', 'PSFSignal', 'SNR', 'Stars'
getFilterHigh(name)
{
      console.writeln("getFilterHigh " + name);
      if (name == 'None') {
            return false;
      }
      var index_info = this.findFilterIndex(name);
      var filter_high = index_info[1];

      return filter_high;
}

getScaledValNeg(val, min, max)
{
      if (min == max) {
            return 0.5;
      } else {
            return 1-(val-min)/(max-min);
      }
}

getScaledValPos(val, min, max)
{
      if (min == max) {
            return 0.5;
      } else {
            return (val-min)/(max-min);
      }
}

// Column indices of the ImageAnalysis measurements table.
// Columns 1 and 2 (measurementApproved, measurementLocked) are used directly
// as [1] and [2]: [1] is the enabled flag and [2] is the reason a measurement
// is filtered out (0 = not filtered, 1 = SSWEIGHT limit, 2 = outliers).
// FWHM is measurementFWHMpx, in pixels. Undefined values are stored as zeros.
measurementColumns()
{
      const C = ImageAnalysis;
      return {
            path: C.measurements_measurementPath,
            weight: C.measurements_measurementWeight,
            FWHM: C.measurements_measurementFWHMpx,
            eccentricity: C.measurements_measurementEccentricity,
            PSFSignal: C.measurements_measurementPSFSignalWeight,
            SNR: C.measurements_measurementSNR,
            median: C.measurements_measurementMedian,
            stars: C.measurements_measurementStars,
            scale: C.measurements_measurementScale
      };
}

getImageAnalysisMeasurements(fileNames, flowchart_name)
{
      console.writeln("run ImageAnalysis on " + fileNames.length + " files");
      if (flowchart_name) {
            var node = this.flowchart.flowchartOperation(flowchart_name);
      }

      var P = new ImageAnalysis;
      P.task = ImageAnalysis.Task_Measure;
      P.frames = this.fileNamesToEnabledPathSubframes(fileNames);     // [ frameEnabled, framePath, frameLocalNormalizationDataPath, frameDrizzleDataPath ]
      P.noiseLayers = 2;
      P.maxPSFFits = 8000;
      P.fileCache = false;                  // always measure, cached values could hide measurement changes
      P.extendedMeasurements = false;       // gradient, banding and trails are not used
      P.onError = ImageAnalysis.OnError_Continue;

      P.executeGlobal();

      console.writeln("ImageAnalysis completed");

      this.printAndSaveProcessValues(P);
      if (flowchart_name) {
            this.engine_end_process(node);
      }
      this.global.imageanalysis_call_count++;

      // Every read of a table parameter builds a new array, so read it once
      var measurements = P.measurements;

      // Set measurementEnabled to true for all measurements
      for (var i = 0; i < measurements.length; i++) {
            measurements[i][1] = true; // measurementEnabled
            measurements[i][2] = 0; // measurementLocked
      }

      return measurements;
}

filterBadPSFImages(fileNames)
{
      var newFileNames = [];
      var indexPSFSignal = this.measurementColumns().PSFSignal;

      this.util.addProcessingStep("Filter bad PSF images");
      console.writeln("fileNames[0]=" + fileNames[0]);

      var measurements = this.getImageAnalysisMeasurements(fileNames, "Filter bad PSF");

      for (var i = 0; i < measurements.length; i++) {
            if (measurements[i][indexPSFSignal] >= this.par.ssweight_limit.val && !isNaN(measurements[i][indexPSFSignal])) {
                  newFileNames[newFileNames.length] = fileNames[i];
            } else {
                  console.noteln("Skipped bad PSF " + measurements[i][indexPSFSignal] +  " in image " + fileNames[i]);
            }
      }

      console.noteln("Accepted " + newFileNames.length + "/" + fileNames.length + " images");

      return newFileNames;
}

getImagePSF(imgWin)
{
      var indexFWHM = this.measurementColumns().FWHM;

      console.writeln("Calculate PSF from image " + imgWin.mainView.id);

      var copy_win = this.util.copyWindowEx(imgWin, "AutoIntegrateTemp", true);

      var fname = File.systemTempDirectory + "/AutoIntegrateTemp.xisf";
      console.writeln("getImagePSF input file " + fname);
      if (!copy_win.saveAs(fname, false, false, false, false)) {
            this.util.closeOneWindowById(copy_win.mainView.id);
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("Failed to save image to get image PSF: " + fname);
      }
      this.util.closeOneWindowById(copy_win.mainView.id);

      console.writeln("Using saved image " + fname);

      var measurements = this.getImageAnalysisMeasurements([ fname ], "Get PSF");

      return measurements[0][indexFWHM];
}

// PSFPower was a SubframeSelector measurement, ImageAnalysis does not have it.
// Old settings may still have it as a filter limit or sort order type.
removeObsoleteFilterTypes()
{
      var filter_limits = [ this.par.filter_limit1_type, this.par.filter_limit2_type, this.par.filter_limit3_type, this.par.filter_limit4_type ];
      for (var i = 0; i < filter_limits.length; i++) {
            if (filter_limits[i].val == 'PSFPower') {
                  console.warningln("Filter limit PSFPower is no longer supported, filter not used");
                  filter_limits[i].val = 'None';
                  if (filter_limits[i].reset != undefined) {
                        filter_limits[i].reset();
                  }
            }
      }
      if (this.par.sort_order_type.val == 'PSFPower') {
            console.warningln("Sort order PSFPower is no longer supported, using SSWEIGHT");
            this.par.sort_order_type.val = 'SSWEIGHT';
            if (this.par.sort_order_type.reset != undefined) {
                  this.par.sort_order_type.reset();
            }
      }
}

// returns [ index, filter_high ]
// index is the index in the measurements array
// filter_high is true if the filter is high limit, false if low limit
findFilterIndex(name)
{
      var col = this.measurementColumns();
      switch (name) {
            case 'SSWEIGHT':
                  return [ col.weight, false ];
            case 'FWHM':
                  return [ col.FWHM, true ];
            case 'Eccentricity':
                  return [ col.eccentricity, true ];
            case 'PSFSignal':
                  return [ col.PSFSignal, false ];
            case 'SNR':
                  return [ col.SNR, false ];
            case 'Stars':
                  return [ col.stars, false ];
            default:
                  this.util.throwFatalError("Unknown measure filtering name " + name);
                  return [ 0, false ];
      }
}

getFilterLimitType(name)
{
      var index_info = this.findFilterIndex(name);
      var filter_high = index_info[1];
      if (filter_high) {
            return 'max';
      } else {
            return 'min';
      }
}

// Check that measurement value is a bad value and return it as a text string
getBadMeasurementValueTxt(value)
{
      if (isNaN(value)) {
            return "NaN";
      } else if (value == null) {
            return "null";
      } else if (value == undefined) {
            return "undefined";
      } else {
            return "bad";
      }
}

// Check that measurement value is a valid number and return it as a text string
getMeasurementValueTxt(value)
{
      if (isNaN(value) || value == null || value == undefined) {
            return null;
      } else {
            return value.toFixed(10);
      }
}

measurementToTextWithLimit(measurement_name, val)
{
      var formatting1 = "";
      var formatting2 = "";
      var valtxt = this.getMeasurementValueTxt(val);
      if (valtxt == null) {
            valtxt = this.getBadMeasurementValueTxt(val);
      } else {
            // Check if we have a limit for the value
            if (this.par.filter_limit1_type.val == measurement_name) {
                  var limit = this.par.filter_limit1_val.val;
            } else if (this.par.filter_limit2_type.val == measurement_name) {
                  var limit = this.par.filter_limit2_val.val;
            } else if (this.par.filter_limit3_type.val == measurement_name) {
                  var limit = this.par.filter_limit3_val.val;
            } else if (this.par.filter_limit4_type.val == measurement_name) {
                  var limit = this.par.filter_limit4_val.val;
            } else {
                  var limit = null;
            }
            if (limit != null && limit != 0) {
                  // We have a limit for this measurement
                  valtxt += " (limit " + limit + ")";
                  var filter_type = this.getFilterLimitType(measurement_name);
                  if (filter_type == 'max' && val > limit) {
                        // Above max limit
                        formatting1 = "<b>";
                        formatting2 = "</b>";
                  } else if (filter_type == 'min' && val < limit) {
                        // Below min limit
                        formatting1 = "<b>";
                        formatting2 = "</b>";
                  }
            }
      }
      return formatting1 + measurement_name + ": " + valtxt + formatting2 + "<br>";
}

measurementToText(measurement)
{
      var col = this.measurementColumns();
      var text = "";
      text += this.measurementToTextWithLimit("SSWEIGHT", measurement[col.weight]);
      text += this.measurementToTextWithLimit("FWHM", measurement[col.FWHM]);
      text += this.measurementToTextWithLimit("Eccentricity", measurement[col.eccentricity]);
      text += this.measurementToTextWithLimit("PSFSignal", measurement[col.PSFSignal]);
      text += this.measurementToTextWithLimit("SNR", measurement[col.SNR]);
      text += this.measurementToTextWithLimit("Stars", measurement[col.stars]);
      return text;
}

// Binary search for measurement text in this.global.saved_measurements
// Returns measurement text for filename or empty string if not found
measurementTextForFilename(filename)
{
      // console.writeln("measurementTextForFilenameBinary, filename " + filename);
      if (this.global.saved_measurements == null) {
            return "";
      }
      var indexPath = this.measurementColumns().path;
      if (this.global.saved_measurements_sorted == null) {
            // Make a sorted copy of this.global.saved_measurements
            // console.writeln("measurementTextForFilenameBinary, sorting this.global.saved_measurements");
            this.global.saved_measurements_sorted = this.global.saved_measurements.concat();
            this.global.saved_measurements_sorted.sort( function(a, b) {
                  let a0 = File.extractName(a[indexPath]);
                  let b0 = File.extractName(b[indexPath]);
                  if (a0 < b0) {
                        return -1;
                  } else if (a0 > b0) {
                        return 1;
                  } else {
                        return 0;
                  }
            });
      }
      var low = 0;
      var high = this.global.saved_measurements.length - 1;
      var new_name = File.extractName(filename);
      // We do binary search for file name prefix
      // console.writeln("measurementTextForFilenameBinary, new_name " + new_name + ", low " + low + ", high " + high);
      while (low <= high) {
            var mid = Math.floor((low + high) / 2);
            var mid_name = File.extractName(this.global.saved_measurements_sorted[mid][indexPath]);
            if (mid_name.startsWith(new_name)) {
                  // Found a match, return the measurement text
                  // console.writeln("measurementTextForFilenameBinary, found match for " + new_name + " in " + mid_name);
                  return this.measurementToText(this.global.saved_measurements_sorted[mid]);
            } else if (mid_name < new_name) {
                  // Search in the right half
                  low = mid + 1;
            } else {
                  // Search in the left half
                  high = mid - 1;
            }
      }
      // If we reach here, no match was found
      // console.writeln("measurementTextForFilenameBinary, no measurement found for " + filename);
      // No measurement found for this filename
      return "";
}

sortMeasurements(measurements, filtered_files, sort_order)
{
      var col = this.measurementColumns();
      var indexWeight = col.weight;
      var indexPSFSignal = col.PSFSignal;
      var ascending_order = false;

      if (sort_order == 'File name') {
            // Sort by File name
            var sortIndex = col.path;
            measurements.sort( function(a, b) {
                  let a0 = a[sortIndex];
                  let b0 = b[sortIndex];
                  if (a0 < b0) {
                        return -1;
                  } else if (a0 > b0) {
                        return 1;
                  } else {
                        return 0;
                  }
            });
            console.writeln("sortMeasurements, sort by File name");
            // Sort filtered files by File name
            filtered_files.sort( function(a, b) {
                  let a0 = a[sortIndex];
                  let b0 = b[sortIndex];
                  if (a0 < b0) {
                        return -1;
                  } else if (a0 > b0) {
                        return 1;
                  } else {
                        return 0;
                  }
            });
      } else {
            if (sort_order == 'SSWEIGHT' || sort_order == null) {
                  // Sort by SSWEIGHT
                  // It is the default order
                  console.writeln("sortMeasurements, sort by SSWEIGHT");
                  var sortIndex = indexWeight;
            } else {
                  console.writeln("sortMeasurements, sort by " + sort_order);
                  let filterIndex = this.findFilterIndex(sort_order);
                  var sortIndex = filterIndex[0];
                  var ascending_order = filterIndex[1];
            }

            // Sorting for files that are filtered out
            if (sortIndex == indexWeight) {
                  // We have not calculated SSWEIGHT for filtered files so
                  // we use PSFSignal
                  console.writeln("sortMeasurements, sort filtered files by PSFSignal");
                  var filteredSortIndex = indexPSFSignal;
            } else {
                  // Use filterIndex for sorting
                  var filteredSortIndex = sortIndex;
            }
            if (ascending_order) {
                  // Sort by filteredSortIndex in ascending order
                  filtered_files.sort( function(a, b) {
                        return a[filteredSortIndex] - b[filteredSortIndex];
                  });
            } else {
                  filtered_files.sort( function(a, b) {
                        return b[filteredSortIndex] - a[filteredSortIndex];
                  });
            }

            // Sorting for included measurements files
            if (ascending_order) {
                  measurements.sort( function(a, b) {
                        return a[sortIndex] - b[sortIndex];
                  });
            } else {
                  // Sort by sortIndex in descending order
                  measurements.sort( function(a, b) {
                        return b[sortIndex] - a[sortIndex];
                  });
            }
      }
}

// If weight_filtering == true and treebox_filtering == true
//    returns array of [ filename, checked, weight ]
// else
//    returns array of [ filename, weight ]
imageAnalysisMeasure(fileNames, weight_filtering, treebox_filtering, measurementFileNames, sort_order = null)
{
      console.writeln("imageAnalysisMeasure, input[0] " + fileNames[0]);

      var col = this.measurementColumns();
      var indexPath = col.path;
      var indexWeight = col.weight;
      var indexFWHM = col.FWHM;
      var indexEccentricity = col.eccentricity;
      var indexPSFSignal = col.PSFSignal;
      var indexSNRWeight = col.SNR;
      var indexStars = col.stars;
      var fast_mode = false;

      this.removeObsoleteFilterTypes();
      if (sort_order == 'PSFPower') {
            sort_order = this.par.sort_order_type.val;
      }

      if (this.global.get_flowchart_data) {
            if (this.par.use_fastintegration.val && this.par.fastintegration_fast_imageanalysis.val) {
                  var node = this.flowchart.flowchartOperation("Fast ImageAnalysis");
            } else {
                  var node =  this.flowchart.flowchartOperation("ImageAnalysis");
            }
            var ssFiles = [];
            for (var i = 0; i < fileNames.length; i++) {
                  ssFiles[ssFiles.length] = [ fileNames[i], 1 ];
            }
            return ssFiles;
      }

      if (this.par.use_fastintegration.val && this.par.fastintegration_fast_imageanalysis.val) {
            var node = this.flowchart.flowchartOperation("Fast ImageAnalysis");
            fast_mode = true;
      } else {
            var node = this.flowchart.flowchartOperation("ImageAnalysis");
      }

      if (this.global.saved_measurements == null) {
            // collect new measurements
            console.writeln("imageAnalysisMeasure, collect measurements");
            this.global.saved_measurements = this.getImageAnalysisMeasurements(measurementFileNames, null);
            this.global.saved_measurements_sorted = null;
      }

      // Find measurements from this.global.saved_measurements
      // We may have collected more measurements using measurementFileNames than we
      // have in files in fileNames so we create a new array
      console.writeln("imageAnalysisMeasure, use saved measurements");
      var measurements = null;
      for (var retrycount = 0; retrycount < 2; retrycount++) {
            measurements = [];
            var missing_files = [];
            // Loop through all fileNames and find matching measurements
            for (var i = 0; i < fileNames.length; i++) {
                  var found = false;
                  for (var j = 0; j < this.global.saved_measurements.length; j++) {
                        var saved_name = File.extractName(this.global.saved_measurements[j][indexPath]);
                        var new_name = File.extractName(fileNames[i]);
                        if (saved_name.startsWith(new_name)) {
                              measurements[measurements.length] = this.global.saved_measurements[j];
                              measurements[measurements.length-1][indexPath] = fileNames[i];
                              found = true;
                              break;
                        }
                  }
                  if (!found) {
                        missing_files[missing_files.length] = fileNames[i];
                  }
            }
            if (fast_mode && measurements.length > 0 && measurements.length == this.global.saved_measurements.length) {
                  // Fast mode, we have less measurements than files, found all measurements
                  console.writeln("imageAnalysisMeasure, fast mode, found all " + measurements.length + " measurements");
                  break;
            } else if (measurements.length == fileNames.length) {
                  // We have found all measurements for the files
                  console.writeln("imageAnalysisMeasure, found all measurements for " + fileNames.length + " files");
                  break;
            } else {
                  // We have found some measurements, but not all
                  // something went wrong, list are not compatible, generate new ones
                  console.writeln("imageAnalysisMeasure, found " + measurements.length + " measurements for " + fileNames.length + " files");
                  if (this.global.saved_measurements.length > 0) {
                        console.writeln("imageAnalysisMeasure, saved_measurements[0][indexPath] " + this.global.saved_measurements[0][indexPath]);
                  }
                  console.writeln("imageAnalysisMeasure, saved measurements not found for " + missing_files.length + " files, first " + missing_files[0]);
                  console.writeln("imageAnalysisMeasure, retry measurements");
                  measurements = null;
                  console.writeln("imageAnalysisMeasure, collect new measurements");
                  this.global.saved_measurements = this.getImageAnalysisMeasurements(measurementFileNames, null);
                  this.global.saved_measurements_sorted = null;
                  continue; // Retry to find measurements
            }
      }

      if (this.global.testmode) {
            if (this.global.imageanalysis_call_count > 1) {
                  // We should call ImageAnalysis only once in normal processing
                  this.util.throwFatalError("imageAnalysisMeasure, ImageAnalysis called multiple times, this is not allowed in test mode.");
            }
      }

      if (measurements == null) {
            this.util.throwFatalError("imageAnalysisMeasure, could not find measurements for all files. Please check that all files are available and that the measurement files are not corrupted.");
      }

      this.engine_end_process(node);     // Update procesing time

      // Reset measurementEnabled and measurementLocked
      // measurementEnabled is true for all measurements, measurementLocked is 0
      for (var i = 0; i < measurements.length; i++) {
            measurements[i][1] = true; // measurementEnabled
            measurements[i][2] = 0; // measurementLocked
            measurements[i].left_out = null; // reason if filtered out, for recordImageQuality
            // measurementLocked is used for metrics visualizer to show measurements that are filtered out
            // measurementLocked is 0 for measurements that are not filtered out,
            // 1 for measurements that are filtered out by SSWEIGHT limit and 2 for measurements that are filtered out by outliers
      }

      // We filter outliers here so they are not included in the
      // min/max calculations below
      // In fast mode only a subset of files is measured, so we do not filter
      // outliers, otherwise only measured files could be filtered
      var filtered_files = [];
      if (!fast_mode) {
            measurements = this.filterOutliers(measurements, "FWHM", indexFWHM, this.par.outliers_fwhm.val, indexPath, filtered_files);
            measurements = this.filterOutliers(measurements, "Eccentricity", indexEccentricity, this.par.outliers_ecc.val, indexPath, filtered_files);
            measurements = this.filterOutliers(measurements, "SNR", indexSNRWeight, this.par.outliers_snr.val, indexPath, filtered_files);
            measurements = this.filterOutliers(measurements, "PSFSignal", indexPSFSignal, this.par.outliers_psfsignal.val, indexPath, filtered_files);
            measurements = this.filterOutliers(measurements, "Stars", indexStars, this.par.outliers_stars.val, indexPath, filtered_files);
      }

      console.writeln("imageAnalysisMeasure:calculate weight");

      /* Calculate weight */
      var FWHMMin = this.findMin(measurements, indexFWHM);
      var FWHMMax = this.findMax(measurements, indexFWHM);
      var EccentricityMin = this.findMin(measurements, indexEccentricity);
      var EccentricityMax = this.findMax(measurements, indexEccentricity);
      var SNRWeightMin = this.findMin(measurements, indexSNRWeight);
      var SNRWeightMax = this.findMax(measurements, indexSNRWeight);
      var PSFSignalMin = this.findMin(measurements, indexPSFSignal);
      var PSFSignalMax = this.findMax(measurements, indexPSFSignal);
      var StarsMin = this.findMin(measurements, indexStars);
      var StarsMax = this.findMax(measurements, indexStars);

      console.writeln("FWHMMin " + FWHMMin + ", EccMin " + EccentricityMin + ", SNRMin " + SNRWeightMin + ", PSFSignalMin " + PSFSignalMin + ", StarsMin " + StarsMin);
      console.writeln("FWHMMax " + FWHMMax + ", EccMax " + EccentricityMax + ", SNRMax " + SNRWeightMax + ", PSFSignalMax " + PSFSignalMax + ", StarsMax " + StarsMax);

      for (var i = 0; i < measurements.length; i++) {
            var FWHM = measurements[i][indexFWHM];
            if (isNaN(FWHM)) {
                  measurements[i][indexFWHM] = 0;
                  FWHM = 0;
            }
            var Eccentricity = measurements[i][indexEccentricity];
            if (isNaN(Eccentricity)) {
                  measurements[i][indexEccentricity] = 0;
                  Eccentricity = 0;
            }
            var SNRWeight = measurements[i][indexSNRWeight];
            if (isNaN(SNRWeight)) {
                  measurements[i][indexSNRWeight] = 0;
                  SNRWeight = 0;
            }
            var SSWEIGHT;
            /* Defaults below for Noise, Stars and Generic options are from script Weighted Batch Preprocessing v1.4.0
             * https://www.tommasorubechi.it/2019/11/15/the-new-weighted-batchpreprocessing/
             */
            switch (this.par.use_weight.val) {
                  case 'Generic':
                        /* Generic weight.
                         */
                        SSWEIGHT = 20*this.getScaledValNeg(FWHM, FWHMMin, FWHMMax) + 
                              15*this.getScaledValNeg(Eccentricity, EccentricityMin, EccentricityMax) + 
                              25*this.getScaledValPos(SNRWeight, SNRWeightMin, SNRWeightMax) +
                              40;
                        break;
                  case 'Noise':
                        /* More weight on noise.
                         */
                        SSWEIGHT = 5*this.getScaledValNeg(FWHM, FWHMMin, FWHMMax) + 
                              10*this.getScaledValNeg(Eccentricity, EccentricityMin, EccentricityMax) + 
                              20*this.getScaledValPos(SNRWeight, SNRWeightMin, SNRWeightMax) +
                              65;
                        break;
                  case 'Stars':
                        /* More weight on stars.
                         */
                        SSWEIGHT = 35*this.getScaledValNeg(FWHM, FWHMMin, FWHMMax) + 
                              35*this.getScaledValNeg(Eccentricity, EccentricityMin, EccentricityMax) + 
                              20*this.getScaledValPos(SNRWeight, SNRWeightMin, SNRWeightMax) +
                              10;
                        break;
                  case 'PSF Signal':
                        SSWEIGHT = measurements[i][indexPSFSignal];
                        if (isNaN(SSWEIGHT)) {
                              SSWEIGHT = 0;
                              measurements[i][indexPSFSignal] = 0;
                        }
                        break;
                  case 'PSF Signal scaled':
                        SSWEIGHT = 99 * this.getScaledValPos(measurements[i][indexPSFSignal], PSFSignalMin, PSFSignalMax) + 1;
                        break;
                  case 'FWHM scaled':
                        SSWEIGHT = 99 * this.getScaledValNeg(measurements[i][indexFWHM], FWHMMin, FWHMMax) + 1;
                        break;
                  case 'Eccentricity scaled':
                        SSWEIGHT = 99 * this.getScaledValNeg(measurements[i][indexEccentricity], EccentricityMin, EccentricityMax) + 1;
                        break;
                  case 'SNR scaled':
                        SSWEIGHT = 99 * this.getScaledValPos(measurements[i][indexSNRWeight], SNRWeightMin, SNRWeightMax) + 1;
                        break;
                  case 'Star count':
                        SSWEIGHT = measurements[i][indexStars] + 1;      // Add one to avoid zero value
                        break;
                  default:
                        this.util.throwFatalError("Invalid option " + this.par.use_weight.val);
            }
            if (isNaN(SSWEIGHT)) {
                  SSWEIGHT = 0;
            }
            console.writeln("SSWEIGHT " + SSWEIGHT + ", FWHM " + FWHM + ", Ecc " + Eccentricity + ", SNR " + SNRWeight + 
                              ", Stars " + measurements[i][indexStars] + ", PSFSignal " + measurements[i][indexPSFSignal] +
                              ", " + measurements[i][indexPath]);
            // set SSWEIGHT to indexWeight column
            measurements[i][indexWeight] = SSWEIGHT;
      }
      console.writeln("SSWEIGHTMin " + this.findMin(measurements, indexWeight) + " SSWEIGHTMax " + this.findMax(measurements, indexWeight));
      measurements = this.filterOutliers(measurements, "SSWEIGHT", indexWeight, this.par.outliers_ssweight.val, indexPath, filtered_files);
      // A bigger weight is always better, also with FWHM and Eccentricity scaled, so the limit is a minimum value
      measurements = this.filterLimit(measurements, "SSWEIGHT", [ indexWeight, false ], this.par.ssweight_limit.val, indexPath, filtered_files, true);
      if (this.par.filter_limit1_type.val != 'None' && this.par.filter_limit1_val.val != 0) {
            measurements = this.filterLimit(measurements, this.par.filter_limit1_type.val, this.findFilterIndex(this.par.filter_limit1_type.val), this.par.filter_limit1_val.val, indexPath, filtered_files);
      }
      if (this.par.filter_limit2_type.val != 'None' && this.par.filter_limit2_val.val != 0) {
            measurements = this.filterLimit(measurements, this.par.filter_limit2_type.val, this.findFilterIndex(this.par.filter_limit2_type.val), this.par.filter_limit2_val.val, indexPath, filtered_files);
      }
      if (this.par.filter_limit3_type.val != 'None' && this.par.filter_limit3_val.val != 0) {
            measurements = this.filterLimit(measurements, this.par.filter_limit3_type.val, this.findFilterIndex(this.par.filter_limit3_type.val), this.par.filter_limit3_val.val, indexPath, filtered_files);
      }
      if (this.par.filter_limit4_type.val != 'None' && this.par.filter_limit4_val.val != 0) {
            measurements = this.filterLimit(measurements, this.par.filter_limit4_type.val, this.findFilterIndex(this.par.filter_limit4_type.val), this.par.filter_limit4_val.val, indexPath, filtered_files);
      }

      this.image_quality = { node: node, measurements: measurements.concat(filtered_files) };

      /* Collect FWHM values to a separate array to find median FWHM.*/
      var FWHMValues = [];
      for (var i = 0; i < measurements.length; i++) {
            let FWHM = measurements[i][indexFWHM];
            if (FWHM != undefined && !isNaN(FWHM) && FWHM != 0) {
                  FWHMValues[FWHMValues.length] = FWHM;
            }
      }

      /* Sort values to find median FWHM. */
      FWHMValues.sort( function(a, b) {
            return a - b;
      });
      if (FWHMValues.length >= 3) {
            console.writeln("FWHMValues " + FWHMValues);
            var medianIndex = Math.floor(FWHMValues.length / 2);
            this.medianFWHM = FWHMValues[medianIndex];
      } else if (FWHMValues.length > 0) {
            this.medianFWHM = FWHMValues[0];
      } else {
            this.medianFWHM = null;
      }

      if (this.medianFWHM != null) {
            console.writeln("AutoIntegrateMEDFWHM " + this.medianFWHM);
      } else {
            console.writeln("AutoIntegrateMEDFWHM not available, measurements.length " + measurements.length + ", FWHMValues.length " + FWHMValues.length);
      }

      var ssFiles = [];
      for (var i = 0; i < measurements.length; i++) {
            ssFiles[ssFiles.length] = [ measurements[i][indexPath], measurements[i][indexWeight] ];
      }

      if (weight_filtering) {
            this.sortMeasurements(measurements, filtered_files, sort_order);
            console.writeln("imageAnalysisMeasure, " + filtered_files.length + " discarded files");
            if (this.par.debug.val) {
                  for (var i = 0; i < filtered_files.length; i++) {
                        console.writeln(filtered_files[i][indexPath]);
                  }
            }
            console.writeln("imageAnalysisMeasure, " + measurements.length + " accepted files");
            if (this.par.debug.val) {
                  for (var i = 0; i < measurements.length; i++) {
                        console.writeln(measurements[i][indexPath]);
                  }
            }
            var treeboxfiles = [];
            // add selected files as checked
            for (var i = 0; i < measurements.length; i++) {
                  // Create treeboxfiles as [ filename, checked, weight ]
                  treeboxfiles[treeboxfiles.length] =  [ measurements[i][indexPath], true, measurements[i][indexWeight] ];
            }
            // add filtered files as unchecked
            for (var i = 0; i < filtered_files.length; i++) {
                  treeboxfiles[treeboxfiles.length] = [ filtered_files[i][indexPath], false, 0 ];
            }
            if (treebox_filtering) {
                  return treeboxfiles;
            } else {
                  /* Create AutoWeights.json file sorted by weight. 
                   */
                  if (treeboxfiles.length == 0) {
                        console.noteln("No files, AutoWeights.json not written");
                  } else {
                        // create Json output string
                        let fileInfoList = [];
                        this.util.addJsonFileInfo(fileInfoList, this.global.pages.LIGHTS, treeboxfiles, null);
                        let saveInfo = this.util.initJsonSaveInfo(fileInfoList, false, "");
                        console.writeln("saveInfo " + saveInfo);
                        let saveInfoJson = JSON.stringify(saveInfo, null, 2);
                        console.writeln("saveInfoJson " + saveInfoJson);
                        // save to a file
                        let weightsFile = this.util.ensure_win_prefix("AutoWeights.json");
                        let outputDir = this.util.getOutputDir(treeboxfiles[0][0]);
                        this.util.ensureDir(outputDir);
                        let outputFile = outputDir + weightsFile;
                        console.noteln("Write weights to " + outputFile);
                        var file = new File();
                        file.createForWriting(outputFile);
                        file.outTextLn(saveInfoJson);
                        file.close();
                  }      
                  return ssFiles;
            }
      } else {
            console.writeln("imageAnalysisMeasure, output[0] " + ssFiles[0][0]);
            return ssFiles;
      }
}

// Record measured quality of each image to the flowchart. Must be called after the best image is selected.
// filtered_lights has the original files, names of the measured files start with the original name.
recordImageQuality(filtered_lights, total)
{
      var quality = this.image_quality;
      this.image_quality = null;
      if (quality == null || this.util.step_recorder == null) {
            return;
      }
      const col = this.measurementColumns();
      const round = (val, digits) => isFinite(val) ? Number(Number(val).toFixed(digits)) : 0;

      var lights = [];
      for (var channel in this.channels) {
            var info = filtered_lights ? filtered_lights.allfilesarr[this.channels[channel]] : null;
            if (info && info.files) {
                  info.files.forEach((file) => lights.push({ name: File.extractName(file.name), channel: channel }));
            }
      }
      // Longest name first so that image_10 is not found as image_1
      lights.sort((a, b) => b.name.length - a.name.length);

      var best_name = this.global.best_image ? File.extractName(this.global.best_image) : null;
      var images = quality.measurements.map((m) => {
            var name = File.extractName(m[col.path]);
            var light = lights.find((x) => name.startsWith(x.name));
            var image = { name: light ? light.name : name, filter: light ? light.channel : "",
                          fwhm: round(m[col.FWHM], 2), eccentricity: round(m[col.eccentricity], 2),
                          stars: round(m[col.stars], 0), snr: round(m[col.SNR], 2), scale: round(m[col.scale], 3) };
            if (m.left_out) {
                  image.left_out = m.left_out;
            } else {
                  image.weight = Number(Number(m[col.weight]).toPrecision(4));
            }
            if (name == best_name) {
                  image.reference = true;
            }
            return image;
      });
      this.util.step_recorder.recordQuality(quality.node, { total: total, weight: this.par.use_weight.val, images: images });
}

runImageAnalysis(fileNames)
{
      if (this.par.use_fastintegration.val && this.par.fastintegration_fast_imageanalysis.val) {
            this.util.addProcessingStepAndStatusInfo("Run ImageAnalysis on subset of files");
            var fast_measure = true;
            // Measure only 32 images, picked evenly from the whole list so that
            // the reference image can come from any part of the session
            var cnt = Math.min(32, fileNames.length);
            var measured_files = [];
            for (var i = 0; i < cnt; i++) {
                  measured_files.push(fileNames[Math.floor(i * fileNames.length / cnt)]);
            }
            this.util.addProcessingStep("Fast ImageAnalysis, measure " + cnt + " of " + fileNames.length + " files");
      } else {
            this.util.addProcessingStepAndStatusInfo("Run ImageAnalysis");
            var fast_measure = false;
            var measured_files = fileNames;
      }
      console.writeln("input[0] " + fileNames[0]);

      var ssWeights = this.imageAnalysisMeasure(measured_files, this.par.image_weight_testing.val, false, measured_files);

      if (this.global.get_flowchart_data) {
            var names_and_weights = { filenames: fileNames, ssweights: ssWeights, postfix: "" /* "_a" */ };
            return names_and_weights;
      }

      var newFileNames = [];

      if (this.par.image_weight_testing.val) {
            // Do not generate output files
            var postfix = "";
            for (var i = 0; i < ssWeights.length; i++) {
                  var filePath = ssWeights[i][0];
                  if (filePath != null && filePath != "") {
                        newFileNames[newFileNames.length] = filePath;
                  }
            }
      } else if (fast_measure) {
            // Do not generate output files
            // Keep all files in original order, files that were not measured get weight 0
            var postfix = "";
            var measured_weights = {};
            for (var i = 0; i < ssWeights.length; i++) {
                  measured_weights[ssWeights[i][0]] = ssWeights[i][1];
            }
            ssWeights = [];
            for (var i = 0; i < fileNames.length; i++) {
                  var weight = measured_weights[fileNames[i]];
                  newFileNames[newFileNames.length] = fileNames[i];
                  ssWeights[ssWeights.length] = [ fileNames[i], weight == undefined ? 0 : weight ];
            }
      } else {
            /* Basically we could skip writing SSWEIGHT to output files as we have that
            * information in memory. But for some cases like starting from ImageIntegration
            * and printing best files for each channel it is useful to write
            * output files with SSWEIGHT on them.
            */
            var outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
            var postfix = "" /* "_a" */;
            var outputExtension = ".xisf";
            for (var i = 0; i < ssWeights.length; i++) {
                  var filePath = ssWeights[i][0];
                  if (filePath != null && filePath != "") {
                        var SSWEIGHT = ssWeights[i][1];
                        var newFilePath = this.generateNewFileName(filePath, outputDir, postfix, outputExtension);
                        console.writeln("Writing file " + newFilePath + ", SSWEIGHT=" + SSWEIGHT);
                        var imageWindows = ImageWindow.open(filePath);
                        if (!imageWindows || imageWindows.length == 0) {
                              console.writeln("*** Error: imageWindows.length: ", imageWindows.length);
                              continue;
                        }
                        var imageWindow = imageWindows[0];
                        if (imageWindow == null) {
                              console.writeln("*** Error: Can't read subframe: ", filePath);
                              continue;
                        }
                        this.setSSWEIGHTkeyword(imageWindow, SSWEIGHT);
                        if (!this.writeImage(newFilePath, imageWindow)) {
                              this.util.closeOneWindow(imageWindow);
                              console.writeln(
                              "*** Error: Can't write output image: ", newFilePath
                              );
                              continue;
                        }         
                        this.util.closeOneWindow(imageWindow);
                  }
                  newFileNames[newFileNames.length] = newFilePath;
            }
      }
      this.util.addProcessingStep("runImageAnalysis, input " + fileNames.length + " files, output " + newFileNames.length + " files");
      console.writeln("output[0] " + newFileNames[0]);

      var names_and_weights = { filenames: newFileNames, ssweights: ssWeights, postfix: postfix };
      return names_and_weights;
}

findBestSSWEIGHT(parent, names_and_weights, filename_postfix)
{
      var ssweight;
      var fileNames = names_and_weights.filenames;
      var newFileNames = [];

      if (names_and_weights.filenames.length < names_and_weights.ssweights.length) {
            // we have inconsistent lengths
            this.util.throwFatalError("Inconsistent lengths, filenames.length=" + names_and_weights.filenames.length + ", ssweights.length=" + names_and_weights.ssweights.length);
      }

      if (this.par.use_fastintegration.val && this.par.fastintegration_fast_imageanalysis.val) {
            var ssweight_limit = 0;
      } else {
            var ssweight_limit = this.par.ssweight_limit.val;
      }

      // With FastIntegration prefer a reference image from the middle half of the files.
      // With field rotation and drift a reference from the middle is closest to all other
      // images, so less of the integrated image has low coverage. Files are assumed to be
      // in time order.
      var prefer_middle = this.par.use_fastintegration.val;
      var middle_start = Math.floor(fileNames.length / 4);
      var middle_end = fileNames.length - middle_start;
      var middle_best_image = null;
      var middle_best_ssweight = 0;
      var middle_best_naxis = 0;

      this.global.best_ssweight = 0;
      this.global.best_image = null;

      /* Loop through files and find image with best SSWEIGHT.
       */
      this.util.addProcessingStepAndStatusInfo("Find best SSWEIGHT");
      var n = 0;
      var first_image = true;
      var best_ssweight_naxis = 0;
      var file_name_text_best_image = null;
      var file_name_text_best_image_ssweight = 0;
      var found_user_selected_best_image = null;
      var found_user_selected_best_image_ssweight = 0;
      for (var i = 0; i < fileNames.length; i++) {
            var filePath = fileNames[i];
            var keywords = this.getFileKeywords(filePath);

            n++;

            // First get naxis1 since we do not know
            // the order for keywords
            var naxis1 = 0;
            for (var j = 0; j < keywords.length; j++) {
                  var value = keywords[j].strippedValue.trim();
                  switch (keywords[j].name) {
                        case "TELESCOP":
                              console.writeln("telescop=" +  value);
                              break;
                        case "NAXIS1":
                              console.writeln("naxis1=" + value);
                              naxis1 = parseInt(value);
                              break;
                        default:
                              break;
                  }
            }
            var accept_file = true;
            var ssweight_found = false;
            ssweight = 0;
            if (names_and_weights.ssweights.length > i) {
                  // take SSWEIGHT from the calculated array
                  ssweight_found = true;
                  ssweight = names_and_weights.ssweights[i][1];
                  console.writeln("calculated ssweight=" +  ssweight);
            } else {
                  // try to find SSWEIGHT from the file
                  for (var j = 0; j < keywords.length; j++) {
                        var value = keywords[j].strippedValue.trim();
                        switch (keywords[j].name) {
                              case "SSWEIGHT":
                                    ssweight_found = true;
                                    ssweight = parseFloat(value);
                                    console.writeln("file ssweight=" +  ssweight);
                                    break;
                              default:
                                    break;
                        }
                  }
            }
            if (this.global.user_selected_best_image != null 
                && found_user_selected_best_image == null
                && this.util.compareReferenceFileNames(this.global.user_selected_best_image, filePath, filename_postfix))
              {
                    found_user_selected_best_image = filePath;
                    found_user_selected_best_image_ssweight = ssweight;
                    console.writeln("found user selected best image " + this.global.user_selected_best_image + " as " + filePath);
              }
              if (fileNames[i].indexOf("best_image") != -1) {
                    // User has marked this image as the best
                    file_name_text_best_image = filePath;
                    file_name_text_best_image_ssweight = ssweight;
                    console.writeln("found text 'best_image' from file name " + filePath);
              }
              if (ssweight_found) {
                  this.ssweight_set = true;
                  if (ssweight >= ssweight_limit) {
                        if (!first_image && naxis1 > best_ssweight_naxis) {
                              this.util.addProcessingStep("Files have different resolution, using bigger NAXIS1="+naxis1+" for best SSWEIGHT");
                        }
                        if (first_image || 
                            naxis1 > best_ssweight_naxis ||
                            (ssweight > this.global.best_ssweight &&
                             naxis1 == best_ssweight_naxis))
                        {
                              /* Set a new best image if
                              - this is the first image
                              - this has a bigger resolution
                              - this has a bigger SSWEIGHT value and is the same resolution
                              */
                              this.global.best_ssweight = ssweight;
                              console.writeln("new best_ssweight=" +  this.global.best_ssweight);
                              this.global.best_image = filePath;
                              best_ssweight_naxis = naxis1;
                              first_image = false;
                        }
                        if (prefer_middle && i >= middle_start && i < middle_end
                            && ssweight > 0
                            && (naxis1 > middle_best_naxis || (ssweight > middle_best_ssweight && naxis1 == middle_best_naxis)))
                        {
                              middle_best_image = filePath;
                              middle_best_ssweight = ssweight;
                              middle_best_naxis = naxis1;
                        }
                  } else {
                        console.writeln("below ssweight limit " + this.par.ssweight_limit.val + ", skip image");
                        accept_file = false;
                  }
                  if (this.gui) {
                        this.guiSetTreeBoxNodeSsweight(parent.treeBox[this.global.pages.LIGHTS], filePath, ssweight, filename_postfix);
                  }
            }
            if (accept_file) {
                  newFileNames[newFileNames.length] = fileNames[i];
            }
      }
      if (newFileNames.length == 0) {
            this.util.throwFatalError("No files found for processing.");
      }
      if (middle_best_image != null && middle_best_image != this.global.best_image) {
            // SSWEIGHT values have no fixed scale, so compare to the best image
            if (middle_best_naxis == best_ssweight_naxis && middle_best_ssweight >= 0.8 * this.global.best_ssweight) {
                  this.util.addProcessingStep("Using best image from the middle of the files " + middle_best_image +
                                              ", ssweight " + middle_best_ssweight + " (best " + this.global.best_ssweight + ")");
                  this.global.best_image = middle_best_image;
                  this.global.best_ssweight = middle_best_ssweight;
            } else {
                  console.writeln("Best image from the middle of the files " + middle_best_image +
                                  " has too low ssweight " + middle_best_ssweight + ", using best image");
            }
      }
      if (found_user_selected_best_image != null || file_name_text_best_image != null) {
            if (found_user_selected_best_image != null) {
                  console.writeln("Using user selected best image " + found_user_selected_best_image + ", ssweight " + found_user_selected_best_image_ssweight);
                  this.global.best_image = found_user_selected_best_image;
                  this.global.best_ssweight = found_user_selected_best_image_ssweight;
            } else {
                  console.writeln("Using best image as a file with text best_image " + file_name_text_best_image + ", ssweight " + file_name_text_best_image_ssweight);
                  this.global.best_image = file_name_text_best_image;
                  this.global.best_ssweight = file_name_text_best_image_ssweight;
            }
      } else if (this.global.best_image != null) {
            console.writeln("Using best image " + this.global.best_image);
      } else {
            console.writeln("Unable to find image with best SSWEIGHT, using first image " + newFileNames[0]);
            this.global.best_image = newFileNames[0];
            this.global.best_ssweight = 1.0;
      }
      return [ this.global.best_image, newFileNames ];
}

filterByFileName(filePath, filename_postfix)
{
      var basename = File.extractName(filePath);
      var filter = basename.slice(0, basename.length - filename_postfix.length).slice(-2);
      
      if (this.global.debug) console.writeln("filterByFileName:filePath=" + basename + ", filename_postfix=" + filename_postfix + ", filter=" + filter);
      
      // Create filter based of file name ending.
      switch (filter) {
            case '_L':
                  filter = 'L';
                  break;
            case '_R':
                  filter = 'R';
                  break;
            case '_G':
                  filter = 'G';
                  break;
            case '_B':
                  filter = 'B';
                  break;
            case '_S':
                  filter = 'S';
                  break;
            case '_H':
                  filter = 'H';
                  break;
            case '_O':
                  filter = 'O';
                  break;
            default:
                  filter = null;
                  break;
      }
      if (filter != null) {
            if (this.global.debug) console.writeln("filterByFileName:file end filter=" + filter);
            return filter;
      }
      // Check if filter name is embedded in file name.
      var names = [ '_Luminance_', '_Red_', '_Green_', '_Blue_', '_SII_', '_Halpha_', '_OIII_' ];
      var filters = [ 'L', 'R', 'G', 'B', 'S', 'H', 'O' ];
      for (var i = 0; i < names.length; i++) {
            if (basename.indexOf(names[i]) != -1) {
                  if (this.global.debug) console.writeln("filterByFileName:file name filter=" + filters[i]);
                  return filters[i];
            }
      }
      if (this.global.debug) console.writeln("filterByFileName:filter not found");
      return null;
}

// Update files.images info for a channel. Find the best image for a channel
// using either ssweight or user chosen reference image.
// For image integration are ordered so that the best image is first. We also
// record best image separately that use used by local normalization.
updateFilesInfo(parent, files, filearr, filter, filename_postfix)
{
      console.writeln("updateFilesInfo, " + filearr.length + " " + filter + " files");

      // Check if we have user selected reference image for the channel.
      var refImage = null;
      for (var i = 0; i < this.global.user_selected_reference_image.length && !this.global.get_flowchart_data; i++) {
            if (this.global.user_selected_reference_image[i][1] == filter) {
                  refImage = this.global.user_selected_reference_image[i][0];
                  console.writeln("User selected reference image " + refImage);
                  break;
            }
      }
      if (refImage != null) {
            // Find refImage from the list. In the files list we have .xisf files that
            // have a postfix like _cc already added to file name. So we try match
            // the base file names. We ignore directory as output files are placed
            // info a different directory.
            for (var i = 0; i < filearr.length; i++) {
                  if (this.util.compareReferenceFileNames(refImage, filearr[i].name, filename_postfix)) {
                        refImage = filearr[i].name;
                        break;
                  }
            }
            if (i == filearr.length) {
                  if (this.par.fast_mode.val || this.global.max_lights_per_filter > 0) {
                        // Reference image can be dropped from a subset of files, or have
                        // a different name after fast mode binning
                        this.util.addWarningStatus("User selected reference image " + refImage + " for filter " + filter + " not found from a subset of images, using automatic reference image");
                        refImage = null;
                  } else {
                        this.util.throwFatalError("User selected reference image " + refImage + " for filter " + filter + " not found from image list, filename_postfix " + filename_postfix);
                  }
            }
      }

      // Update files object.
      var automatic_reference_image = null;
      for (var i = 0; i < filearr.length; i++) {
            var found_best_image = false;
            if (refImage != null && filearr[i].name == refImage) {
                  found_best_image = true;
                  console.writeln(filter + " user selected best image " + filearr[i].name + " as reference image, ssweight=" + filearr[i].ssweight);
            } else if (refImage == null && (files.best_image == null || filearr[i].ssweight > files.best_ssweight)) {
                  found_best_image = true;
                  automatic_reference_image = filearr[i].name;
                  console.writeln(filter + " new best_ssweight=" + filearr[i].ssweight);
            }
            if (found_best_image) {
                  /* Add best image first in the array. It is the reference image for
                   * image integration and local normalization.
                   */
                  files.best_ssweight = filearr[i].ssweight;
                  files.best_image = filearr[i].name;
                   this.insert_image_for_integrate(files.images, filearr[i].name, filearr[i].ssweight);
            } else {
                  this.append_image_for_integrate(files.images, filearr[i].name, filearr[i].ssweight);
            }
            files.ssweights[filearr[i].name] = Number(filearr[i].ssweight);
            files.exptime += filearr[i].exptime;
      }
      if (automatic_reference_image != null && this.gui && !this.global.get_flowchart_data) {
            console.writeln("Set automatic reference image " + automatic_reference_image + " for filter " + filter + ", ssweight=" + files.best_ssweight);
            this.gui.setReferenceImageInTreeBox(parent, parent.treeBox[this.global.pages.LIGHTS], automatic_reference_image, filename_postfix, filter);
      }
}

init_images()
{
      return { images: [], best_image: null, best_ssweight: 0, exptime: 0, ssweights: {} };
}

getFileKeywords(filePath)
{
      if (this.global.debug) console.writeln("getFileKeywords " + filePath);
      var keywords = [];

      if (this.global.get_flowchart_data && !File.exists(filePath)) {
            return [];
      }

      var ext = '.' + filePath.split('.').pop();
      var F = new FileFormat(ext, true/*toRead*/, false/*toWrite*/);
      if (F.isNull) {
            this.util.throwFatalError("No installed file format can read \'" + ext + "\' files."); // shouldn't happen
      }
      var f = new FileFormatInstance(F);
      if (f.isNull) {
            this.util.throwFatalError("Unable to instantiate file format: " + F.name);
      }
      var info = f.open(filePath, "verbosity 0"); // do not fill the console with useless messages
      if (info == null) {
            this.util.throwFatalError("Unable to open input file: " + filePath);
      }
      if (info.length <= 0) {
            this.util.throwFatalError("Unable to open input file: " + filePath);
      }
      if (F.canStoreKeywords) {
            keywords = f.keywords;
      }
      f.close();

      return keywords;
}

/* Read FITS headers from a file and return its EXPTIME/EXPOSURE value. */
getExptimeFromFile(filePath)
{
      var keywords = this.getFileKeywords(filePath);
      for (var j = 0; j < keywords.length; j++) {
            var value = keywords[j].strippedValue.trim();
            if (keywords[j].name == "EXPTIME" || keywords[j].name == "EXPOSURE") {
                  return parseFloat(value);
            }
      }
      return 0;
}

// Get filter keywpord for image. If filter is not found from FILTER keyword
// or file name, default to color files.
// Parameters:
// filter: FILTER keyword value or null
// filePath: file path
// filename_postfix: file name postfix
getFilterKeywordForImage(filter, filePath, filename_postfix)
{
      if (this.global.debug) console.writeln("filter: " + filter + ", filePath: " + filePath + ", filename_postfix: " + filename_postfix);

      /* 1. Check Hubble filter
       */
      if (filter != null && filter.trim().substring(0, 1) == 'F') {
            // Hubble FILTER starts with F, force using file name
            if (this.global.debug) console.writeln("Hubble filter detected, forcing file name mapping.");
            filter = null;
      }
      /* 2. No filter keyword, check file name
       */
      if (filter == null || this.par.force_file_name_filter.val) {
            // No filter keyword. Try mapping based on file name.
            if (this.global.debug) console.writeln("No filter keyword, trying to map based on file name.");
            filter = this.filterByFileName(filePath, filename_postfix);
            if (filter == null  && this.global.get_flowchart_data) {
                  filter = this.filterByFileName(filePath, '');
            }
      }
      /* 3. No filter keyword or name found, default to color files
       */
      if (filter == null) {
            if (this.global.debug) console.writeln("No filter keyword or name found, defaulting to color files.");
            filter = 'Color';
      }
      /* 4. With monochrome settings, set all as luminance
       */
      if (this.par.monochrome_image.val) {
            if (this.global.debug) console.writeln("Create monochrome image, set filter = Luminance");
            filter = 'Luminance';
      }
      /* 5. Check with full filter name, either from FILTER keyword or file name
       */
      var filter_upper = filter.trim().toUpperCase();
      if (this.global.debug) console.writeln("Full filter name: " + filter_upper);
      switch (filter_upper) {
            case 'LUMINANCE':
            case 'LUM':
            case 'CLEAR':
            case 'L':
                  filter = 'L';
                  break;
            case 'RED':
            case 'R':
                  filter = 'R';
                  break;
            case 'GREEN':
            case 'G':
                  filter = 'G';
                  break;
            case 'BLUE':
            case 'B':
                  filter = 'B';
                  break;
            case 'HALPHA':
            case 'HA':
            case 'H':
                  filter = 'H';
                  break;
            case 'SII':
            case 'S':
                  filter = 'S';
                  break;
            case 'OIII':
            case 'O':
                  filter = 'O';
                  break;
            case 'COLOR':
            case 'NO FILTER':
            case 'L_EN':
            case 'LC':   // Seestar
            case 'LP':   // Seestar
            case 'C':
                  filter = 'C';
                  break;
            default:
                  break;
      }
      /* 6. Do final resolve based on the first letter in the filter
       */
      var filter_keyword = filter.trim().substring(0, 1).toUpperCase();
      if (this.global.debug) console.writeln("Filter keyword: " + filter_keyword);

      return filter_keyword;
}

// Group astrobin info so that for each date there are 
// entries for each filter. Each filter has number of images 
// for each exposure time.
addAstrobinInfo(date_obs, filter, exptime, binning)
{
      if (date_obs == null || date_obs == "") {
            console.writeln("addAstrobinInfo: date_obs is null or empty, filter=" + filter + ", exptime=" + exptime);
            return;
      }
      if (filter == null || filter == "") {
            console.writeln("addAstrobinInfo: filter is null or empty, date_obs=" + date_obs + ", exptime=" + exptime);
            return;
      }
      if (exptime == null || exptime == "") {
            console.writeln("addAstrobinInfo: exptime is null or empty, date_obs=" + date_obs + ", filter=" + filter);
            return;
      }
      // From date obs get only date part
      date_obs = date_obs.split('T')[0];
      // Initialize astrobin_info if not already done
      if (!this.astrobin_info) {
            this.astrobin_info = {};
      }
      if (!this.astrobin_info[date_obs]) {
            this.astrobin_info[date_obs] = {};
      }
      if (!this.astrobin_info[date_obs][filter]) {
            this.astrobin_info[date_obs][filter] = {};
      }
      if (!this.astrobin_info[date_obs][filter][exptime]) {
            this.astrobin_info[date_obs][filter][exptime] = { count: 0, binning: binning };
      }
      var info = this.astrobin_info[date_obs][filter][exptime];
      info.count++;
      if (binning >  info.binning) {
            // Update binning if it is bigger than the current one
            info.binning = binning;
      }
      // console.writeln("addAstrobinInfo: date_obs=" + date_obs + ", filter=" + filter + ", exptime=" + exptime + ", count=" + info.count + ", binning=" + info.binning);
}

getAstrobinFilterNumber(filter)
{
      var number_txt = "";
      switch (filter) {
            case 'L':
                  number_txt = this.par.astrobin_L.val;
                  break;
            case 'R':
                  number_txt = this.par.astrobin_R.val;
                  break;
            case 'G':
                  number_txt = this.par.astrobin_G.val;
                  break;
            case 'B':
                  number_txt = this.par.astrobin_B.val;
                  break;
            case 'H':
                  number_txt = this.par.astrobin_H.val;
                  break;
            case 'S':
                  number_txt = this.par.astrobin_S.val;
                  break;
            case 'O':
                  number_txt = this.par.astrobin_O.val;
                  break;
            case 'C':
            default:
                  number_txt = this.par.astrobin_C.val;
                  break;
      }
      if (number_txt == "") {
            return filter;
      } else {
            return number_txt;
      }
}

// Write astrobin info to a file in CSV format
writeAstrobinInfo()
{
      if (this.astrobin_info == null || Object.keys(this.astrobin_info).length == 0) {
            return;
      }
      console.writeln("writeAstrobinInfo:start");
      var start_timer = this.util.startTimer();
      // Write this.astrobin_info to a file in CSV format
      var outputDir = this.global.outputRootDir + this.global.AutoProcessedDir;
      var outputFile = this.util.ensurePathEndSlash(outputDir) + "AstrobinInfo.csv";
      console.writeln("Writing astrobin info to " + outputFile);
      var file = new File();
      if (this.par.debug.val) console.writeln("writeAstrobinInfo:createForWriting");
      file.createForWriting(outputFile);
      file.outTextLn("date,filter,number,duration,binning");
      for (var date in this.astrobin_info) {
            for (var filter in this.astrobin_info[date]) {
                  for (var exptime in this.astrobin_info[date][filter]) {
                        var info = this.astrobin_info[date][filter][exptime];
                        file.outTextLn(date + "," + this.getAstrobinFilterNumber(filter) + "," + info.count + "," + exptime + "," + info.binning);
                  }
            }
      }
      if (this.par.debug.val) console.writeln("writeAstrobinInfo:close");
      file.close();
      this.util.stopTimer(start_timer, "writeAstrobinInfo");
      if (this.par.debug.val) console.writeln("writeAstrobinInfo:done");
}

// Filter files based on filter keyword/file name.
// files array can be either simple file name array
// or treeboxfiles array having [ filename, checked, weight ] members
getFilterFiles(files, pageIndex, filename_postfix, flochart_files = false, generate_astrobin_info = false)
{
      var luminance = false;
      var rgb = false;
      var narrowband = false;
      this.ssweight_set = false;
      var allfilesarr = [];
      var error_text = "";
      var color_files = false;
      var filterSet = null;
      var imgwidth = 0;
      var imgheigth = 0;
      var minwidth = 0;
      var minheigth = 0;
      var maxwidth = 0;
      var maxheigth = 0;
      var firstDate = null;
      var lastDate = null;
      var filecount = 0;

      var allfiles = {
            L: [], R: [], G: [], B: [], H: [], S: [], O: [], C: []
      };

      switch (pageIndex) {
            case this.global.pages.LIGHTS:
                  filterSet = this.global.lightFilterSet;
                  break;
            case this.global.pages.FLATS:
                  filterSet = this.global.flatFilterSet;
                  break;
            case this.global.pages.FLAT_DARKS:
                  filterSet = this.global.flatDarkFilterSet;
                  break;
      }

      if (filterSet != null) {
            this.util.clearFilterFileUsedFlags(filterSet);
      }

      if (this.par.force_narrowband_mapping.val) {
            narrowband = true;
      }

      if (generate_astrobin_info) {
            // Clear possible old info
            this.astrobin_info = null;
      }

      /* Collect all different file types and some information about them.
       */
      var n = 0;
      for (var i = 0; i < files.length; i++) {
            var filter = null;
            var ssweight = 0;
            var exptime = 0;
            var obj = files[i];
            var use_treebox_ssweight = false;
            var treebox_best_image = false;
            var treebox_reference_image = false;
            var date_obs = null;
            var binning = 1;
            if (Array.isArray(obj)) {
                  // we have treeboxfiles array
                  var filePath = obj[0];
                  var checked = obj[1];
                  if (obj.length > 2) {
                        ssweight = obj[2];
                        use_treebox_ssweight = true;
                  }
                  if (obj.length > 3) {
                        treebox_best_image = obj[3];
                  }
                  if (obj.length > 4) {
                        treebox_reference_image = obj[4];
                  }
            } else {
                  // we have just a file name list
                  var filePath = obj;
                  var checked = true;
            }
            
            if (this.global.debug) console.writeln("getFilterFiles file " +  filePath);

            if (!File.exists(filePath) && !this.global.get_flowchart_data) {
                  console.criticalln("File " + filePath + " does not exist\n");
                  continue;
            }
            /* In flowchart mode some files are not written, for example the files that
             * extractChannels would write. Keywords are not read for those files and the
             * filter is resolved from the file name.
             */
            filecount++;
            if (filterSet != null) {
                  filter = this.util.findFilterForFile(filterSet, filePath, filename_postfix);
            }

            /* Go through keywords in the file.
             */
            var keywords = this.getFileKeywords(filePath);
            n++;
            for (var j = 0; j < keywords.length; j++) {
                  var value = keywords[j].strippedValue.trim();
                  switch (keywords[j].name) {
                        case "FILTER":
                        case "INSFLNAM":
                              if (filter != null) {
                                    if (this.global.debug) console.writeln("filter already found, ignored "+ keywords[j].name + "=" +  value);
                              } else if (!this.par.skip_autodetect_filter.val) {
                                    if (this.global.debug) console.writeln(keywords[j].name + "=" + value);
                                    filter = value;
                              } else {
                                    if (this.global.debug) console.writeln("ignored " + keywords[j].name + "=" +  value);
                              }
                              break;
                        case "SSWEIGHT":
                              if (!use_treebox_ssweight) {
                                    ssweight = parseFloat(value);
                                    if (this.global.debug) console.writeln("SSWEIGHT=" +  ssweight);
                                    this.ssweight_set = true;
                              }
                              break;
                        case "TELESCOP":
                              if (this.global.debug) console.writeln("TELESCOP=" +  value);
                              if (pageIndex == this.global.pages.LIGHTS
                                  && this.local_debayer_pattern == 'Auto'
                                  && value.search(/slooh/i) != -1
                                  && value.search(/T3/) != -1) 
                              {
                                    if (this.global.debug) console.writeln("Set debayer pattern from Auto to None");
                                    this.local_debayer_pattern = 'None';
                              }
                              this.imageSolver.current_telescope_name = value;
                              break;
                        case "NAXIS1":
                              if (this.global.debug) console.writeln("NAXIS1=" + value);
                              var imgwidth = parseFloat(value);
                              if (minwidth == 0 || imgwidth < minwidth) {
                                    minwidth = imgwidth;
                              }
                              if (imgwidth > maxwidth) {
                                    maxwidth = imgwidth;
                              }
                              break;
                        case "NAXIS2":
                              if (this.global.debug) console.writeln("NAXIS2=" + value);
                              var imgheigth = parseFloat(value);
                              if (minheigth == 0 || imgheigth < minheigth) {
                                    minheigth = imgheigth;
                              }
                              if (imgheigth > maxheigth) {
                                    maxheigth = imgheigth;
                              }
                              break;
                        case "EXPTIME":
                        case "EXPOSURE":
                              if (this.global.debug) console.writeln(keywords[j].name + "=" + value);
                              exptime = parseFloat(value);
                              break;
                        case "DATE-OBS":
                              if (this.global.debug) console.writeln(keywords[j].name + "=" + value);
                              date_obs = value;
                              break;
                        case "XBINNING":
                              if (this.global.debug) console.writeln("XBINNING=" + value);
                              var val = parseInt(value);
                              if (val > binning) {
                                    binning = val;
                              }
                              break;
                        case "YBINNING":
                              if (this.global.debug) console.writeln("YBINNING=" + value);
                              var val = parseInt(value);
                              if (val > binning) {
                                    binning = val;
                              }
                              break;
                        default:
                              break;
                  }
            }

            /* Resolve image filter.
             */
            var filter_keyword = this.getFilterKeywordForImage(filter, filePath, filename_postfix);

            if (generate_astrobin_info) {
                  this.addAstrobinInfo(date_obs, filter_keyword, exptime, binning);
            }

            var file_info = { name: filePath, ssweight: ssweight, exptime: exptime, filter: filter_keyword, checked: checked,
                              best_image: treebox_best_image, reference_image: treebox_reference_image,
                              width: imgwidth, heigth: imgheigth, date_obs: date_obs, isFirstDate: false, isLastDate: false };
            if (date_obs != null) {
                  if (firstDate == null || date_obs < firstDate) {
                        if (this.global.debug) console.writeln("firstDate " + date_obs);
                        firstDate = date_obs;
                        this.firstDateFileInfo = file_info;
                  }
                  if (lastDate == null || date_obs > lastDate) {
                        if (this.global.debug) console.writeln("lastDate " + date_obs);
                        lastDate = date_obs;
                        this.lastDateFileInfo = file_info;
                  }
            }
            switch (filter_keyword) {
                  case 'L':
                        if (allfiles.L.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.L[allfiles.L.length] = file_info;
                        luminance = true;
                        break;
                  case 'R':
                        if (allfiles.R.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.R[allfiles.R.length] = file_info;
                        rgb = true;
                        break;
                  case 'G':
                        if (allfiles.G.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.G[allfiles.G.length] = file_info;
                        rgb = true;
                        break;
                  case 'B':
                        if (allfiles.B.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.B[allfiles.B.length] = file_info;
                        rgb = true;
                        break;
                  case 'H':
                        if (allfiles.H.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.H[allfiles.H.length] = file_info;
                        narrowband = true;
                        break;
                  case 'S':
                        if (allfiles.S.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.S[allfiles.S.length] = file_info;
                        narrowband = true;
                        break;
                  case 'O':
                        if (allfiles.O.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.O[allfiles.O.length] = file_info;
                        narrowband = true;
                        break;
                  case 'C':
                  default:
                        if (allfiles.C.length == 0) {
                              console.writeln("Found "+ filter_keyword + " files (" + filePath + ")");
                        }
                        allfiles.C[allfiles.C.length] = file_info;
                        color_files = true;
                        break;
            }
            if (flochart_files) {
                  // Stop as soon as we have collected enough files for the flowchart
                  if (allfiles.C.length >= 3) {
                        break;
                  }
                  // Harder for channel files as we may have random order
                  // We just select all files
            }
      }

      if (this.global.debug) console.writeln("L: " + allfiles.L.length + " R: " + allfiles.R.length + " G: " + allfiles.G.length + " B: " + allfiles.B.length + " H: " + allfiles.H.length + " S: " + allfiles.S.length + " O: " + allfiles.O.length + " C: " + allfiles.C.length);

      allfilesarr[this.channels.L] = { files: allfiles.L, filter: 'L' };
      allfilesarr[this.channels.R] = { files: allfiles.R, filter: 'R' };
      allfilesarr[this.channels.G] = { files: allfiles.G, filter: 'G' };
      allfilesarr[this.channels.B] = { files: allfiles.B, filter: 'B' };
      allfilesarr[this.channels.H] = { files: allfiles.H, filter: 'H' };
      allfilesarr[this.channels.S] = { files: allfiles.S, filter: 'S' };
      allfilesarr[this.channels.O] = { files: allfiles.O, filter: 'O' };
      allfilesarr[this.channels.C] = { files: allfiles.C, filter: 'C' };

      if (color_files && (luminance || rgb || narrowband)) {
            error_text = "Error, cannot mix color and monochrome filter files";
      } else if (rgb && (allfiles.R.length == 0 || allfiles.G.length == 0 || allfiles.B.length == 0)) {
            error_text = "Error, with RGB files for all RGB channels must be given";
      } else if (luminance && (!rgb && !narrowband && !this.par.monochrome_image.val)) {
            error_text = "Error, with luminance files RGB or narrowband channels must be given";
      }

      return { allfilesarr : allfilesarr,
               luminance : luminance, 
               rgb : rgb, 
               narrowband : narrowband,
               color_files : color_files,
               ssweight_set : this.ssweight_set,
               error_text: error_text,
               firstDateFileInfo: this.firstDateFileInfo,
               lastDateFileInfo: this.lastDateFileInfo,
               minwidth : minwidth,
               minheigth : minheigth,
               maxwidth : maxwidth,
               maxheigth : maxheigth,
               filecount : filecount
      };
}

getImagetypFiles(files)
{
      var allfiles = [];

      for (var i = 0; i < this.global.pages.END; i++) {
            allfiles[i] = [];
      }

      /* Collect all different image types types.
       */
      var n = 0;
      for (var i = 0; i < files.length; i++) {
            var imagetyp = null;
            var filePath = files[i];
            
            if (this.global.debug) console.writeln("getImagetypFiles file " +  filePath);
            var keywords = this.getFileKeywords(filePath);
            n++;
            for (var j = 0; j < keywords.length; j++) {
                  var value = keywords[j].strippedValue.trim();
                  switch (keywords[j].name) {
                        case "IMAGETYP":
                              if (this.global.debug) console.writeln("imagetyp=" +  value);
                              imagetyp = value;
                              break;
                        default:
                              break;
                  }
            }

            if (imagetyp == null) {
                  imagetyp = 'Light Frame';
            }
            switch (imagetyp.trim().toLowerCase()) {
                  case 'bias frame':
                  case 'bias':
                  case 'master bias':
                        allfiles[this.global.pages.BIAS][allfiles[this.global.pages.BIAS].length] = filePath;
                        break;
                  case 'dark frame':
                  case 'dark':
                  case 'master dark':
                        allfiles[this.global.pages.DARKS][allfiles[this.global.pages.DARKS].length] = filePath;
                        break;
                  case 'flat frame':
                  case 'flat field':
                  case 'flat':
                  case 'master flat':
                        allfiles[this.global.pages.FLATS][allfiles[this.global.pages.FLATS].length] = filePath;
                        break;
                  case 'flatdark':
                  case 'flat dark':
                  case 'darkflat':
                  case 'dark flat':
                  case 'master flat dark':
                        allfiles[this.global.pages.FLAT_DARKS][allfiles[this.global.pages.FLAT_DARKS].length] = filePath;
                        break;
                  case 'light frame':
                  case 'light':
                  case 'master light':
                  default:
                        allfiles[this.global.pages.LIGHTS][allfiles[this.global.pages.LIGHTS].length] = filePath;
                        break;
            }
      }
      return allfiles;
}

findLRGBchannels(parent, alignedFiles, filename_postfix)
{
      /* Loop through aligned files and find different channels.
       */
      this.util.addProcessingStepAndStatusInfo("Find L,R,G,B,H,S,O and color channels");

      this.L_images = this.init_images();
      this.R_images = this.init_images();
      this.G_images = this.init_images();
      this.B_images = this.init_images();
      this.H_images = this.init_images();
      this.S_images = this.init_images();
      this.O_images = this.init_images();
      this.C_images = this.init_images();

      /* Collect all different file types and some information about them.
       */
      var filter_info = this.getFilterFiles(alignedFiles, this.global.pages.LIGHTS, filename_postfix, false, true);

      var allfilesarr = filter_info.allfilesarr;
      var rgb = filter_info.rgb;
      this.is_color_files = filter_info.color_files;

      // update this.global variables
      this.is_narrowband_files = filter_info.narrowband;
      this.is_rgb_files = filter_info.rgb;
      this.process_narrowband = this.is_narrowband_files;
      this.ssweight_set = filter_info.ssweight_set;

      // Check for synthetic images
      if (allfilesarr[this.channels.C].files.length == 0) {
            if (this.par.synthetic_l_image.val ||
                  (this.par.synthetic_missing_images.val && allfilesarr[this.channels.L].files.length == 0))
            {
                  if (allfilesarr[this.channels.L].files.length == 0) {
                        this.util.addProcessingStep("No luminance images, synthetic luminance image from all other images");
                  } else {
                        this.util.addProcessingStep("Synthetic luminance image from all light images");
                  }
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.R].files);
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.G].files);
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.B].files);
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.H].files);
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.S].files);
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.O].files);
            }
            if (allfilesarr[this.channels.R].files.length == 0 && this.par.synthetic_missing_images.val) {
                  this.util.addProcessingStep("No red images, synthetic red image from luminance images");
                  allfilesarr[this.channels.R].files = allfilesarr[this.channels.R].files.concat(allfilesarr[this.channels.L].files);
            }
            if (allfilesarr[this.channels.G].files.length == 0 && this.par.synthetic_missing_images.val) {
                  this.util.addProcessingStep("No green images, synthetic green image from luminance images");
                  allfilesarr[this.channels.G].files = allfilesarr[this.channels.G].files.concat(allfilesarr[this.channels.L].files);
            }
            if (allfilesarr[this.channels.B].files.length == 0 && this.par.synthetic_missing_images.val) {
                  this.util.addProcessingStep("No blue images, synthetic blue image from luminance images");
                  allfilesarr[this.channels.B].files = allfilesarr[this.channels.B].files.concat(allfilesarr[this.channels.L].files);
            }
            if (this.par.RRGB_image.val) {
                  this.util.addProcessingStep("RRGB image, use R as L image");
                  console.writeln("L images " +  allfilesarr[this.channels.L].files.length);
                  console.writeln("R images " +  allfilesarr[this.channels.R].files.length);
                  allfilesarr[this.channels.L].files = [];
                  allfilesarr[this.channels.L].files = allfilesarr[this.channels.L].files.concat(allfilesarr[this.channels.R].files);
            }
      }

      // Update channel files.images array.  We find best image for a channel
      // and order it so that best image is first. Channel images are used
      // for image integration.
      this.updateFilesInfo(parent, this.L_images, allfilesarr[this.channels.L].files, 'L', filename_postfix);
      this.updateFilesInfo(parent, this.R_images, allfilesarr[this.channels.R].files, 'R', filename_postfix);
      this.updateFilesInfo(parent, this.G_images, allfilesarr[this.channels.G].files, 'G', filename_postfix);
      this.updateFilesInfo(parent, this.B_images, allfilesarr[this.channels.B].files, 'B', filename_postfix);
      this.updateFilesInfo(parent, this.H_images, allfilesarr[this.channels.H].files, 'H', filename_postfix);
      this.updateFilesInfo(parent, this.S_images, allfilesarr[this.channels.S].files, 'S', filename_postfix);
      this.updateFilesInfo(parent, this.O_images, allfilesarr[this.channels.O].files, 'O', filename_postfix);
      this.updateFilesInfo(parent, this.C_images, allfilesarr[this.channels.C].files, 'C', filename_postfix);

      if (this.C_images.images.length > 0) {
            // Color image
            if (this.L_images.images.length > 0) {
                  this.util.throwFatalError("Cannot mix color and luminance filter files");
            }
            if (this.R_images.images.length > 0) {
                  this.util.throwFatalError("Cannot mix color and red filter files");
            }
            if (this.B_images.images.length > 0) {
                  this.util.throwFatalError("Cannot mix color and blue filter files");
            }
            if (this.G_images.images.length > 0) {
                  this.util.throwFatalError("Cannot mix color and green filter files");
            }
      } else {
            if (this.par.monochrome_image.val) {
                  // Monochrome
                  if (this.L_images.images.length == 0) {
                        this.util.throwFatalError("No Luminance images found");
                  }
            } else if (rgb) {
                  // LRGB or RGB
                  if (this.R_images.images.length == 0 && !this.par.integrate_only.val && !this.par.image_weight_testing.val) {
                        this.util.throwFatalError("No Red images found");
                  }
                  if (this.B_images.images.length == 0 && !this.par.integrate_only.val && !this.par.image_weight_testing.val) {
                        this.util.throwFatalError("No Blue images found");
                  }
                  if (this.G_images.images.length == 0 && !this.par.integrate_only.val && !this.par.image_weight_testing.val) {
                        this.util.throwFatalError("No Green images found");
                  }
            }
            if (this.L_images.images.length > 0) {
                  // Use just RGB channels
                  this.is_luminance_images = true;
            }
      }
}

isVariableChar(str) {
      return str.length === 1 && str.match(/[a-z0-9_]/i);
}

add_missing_image(images, to)
{
      for (var i = 0; i < images.length; i++) {
            if (images[i] == to) {
                  break;
            }
      }
      if (i == images.length) {
            // not found, add to list
            images[images.length] = to;
      }
}

printMissingNarrowbandMappingError()
{
      if (this.is_rgb_files && this.is_narrowband_files) {
            console.criticalln("There are both RGB and narrowband files");
            console.criticalln("Specify narrowband mapping or use Ha or Narrowband to RGB mapping");
      } else {
            console.criticalln("There are narrowband files so narrowband mapping is used");
      }
      console.criticalln("Selected narrowband mapping is: " + this.local_narrowband_mapping);
      console.criticalln("- R: " + this.local_R_mapping);
      console.criticalln("- G: " + this.local_G_mapping);
      console.criticalln("- B: " + this.local_B_mapping);
}

ensureLightImages(ch, check_allfilesarr)
{
      var errors = false;

      for (var i = 0; i < check_allfilesarr.length; i++) {
            var filterFiles = check_allfilesarr[i].files;
            var filterName = check_allfilesarr[i].filter;
            if (filterName == ch) {
                  if (filterFiles.length == 0) {
                        errors = true;
                  }
                  break;
            }
      }
      if (errors) {
            var filter_files = "";
            for (var i = 0; i < check_allfilesarr.length; i++) {
                  var filterFiles = check_allfilesarr[i].files;
                  if (filterFiles.length > 0) {
                        filter_files += check_allfilesarr[i].filter + " ";
                  }
            }
            this.util.closeTempWindows();
            this.printMissingNarrowbandMappingError();
            console.criticalln("There are no " + ch + " images, but there are " + filter_files + " images");
            this.util.throwFatalError("There are no " + ch + " images that are needed for PixelMath mapping");
      }
}

findWindowAutoContinuePrefix(to_id, check_basename)
{
      if (this.ppar.autocontinue_win_prefix != "" 
            && this.ppar.autocontinue_win_prefix != this.ppar.win_prefix)
      {
            // Try replacing autocontinue prefix with normal prefix
            if (to_id.startsWith(this.ppar.autocontinue_win_prefix)) {
                  var basename = to_id.substring(this.ppar.autocontinue_win_prefix.length);
                  var win = this.util.findWindow(this.ppar.win_prefix + basename);
                  if (win != null) {
                        return win;
                  }
            }
            // Try replacing normal prefix with autocontinue prefix
            if (to_id.startsWith(this.ppar.win_prefix)) {
                  var basename = to_id.substring(this.ppar.win_prefix.length);
                  var win = this.util.findWindow(this.ppar.autocontinue_win_prefix + basename);
                  if (win != null) {
                        return win;
                  }
            }
      }
      return null;
}

ensureLightImageWindow(to_id, ext)
{
      console.writeln("ensureLightImageWindow " + to_id + ", ext " + ext);
      if (this.findWindowNoPrefixIf(to_id, this.global.run_auto_continue) == null
          && this.findWindowAutoContinuePrefix(to_id, this.global.run_auto_continue) == null
          && this.findWindowNoPrefixIf(to_id + ext, this.global.run_auto_continue) == null)
      {
            this.util.closeTempWindows();
            this.printMissingNarrowbandMappingError();
            this.util.throwFatalError("Could not find image window " + to_id + " that is needed for PixelMath mapping");
      }
}

/* Replace tag "from" with real image name "to" with "ext" added to the end (H -> Integration_H_map) . 
 * Images names listed in the mapping are put into images array without _map added (Integration_H).
 */
replaceMappingImageNamesExt(mapping, from, to, ext, images, check_allfilesarr)
{
      //console.writeln("replaceMappingImageNames in " + mapping + " from " + from + " to " + to);
      mapping = mapping.trim();
      var n = mapping.search(from);
      if (n == -1) {
            // not found
            //console.writeln("replaceMappingImageNames, " + from + " not found");
            return mapping;
      }
      if (mapping.length == 1) {
            // only char must be the one we are looking for
            //console.writeln("replaceMappingImageNames only one char")
            if (check_allfilesarr != null) {
                  this.ensureLightImages(from, check_allfilesarr);
            } else if (images != null) {
                  this.ensureLightImageWindow(to, ext);
                  this.add_missing_image(images, to);
            }
            return to + ext;
      }
      // loop until all occurrences are replaced
      console.writeln("replaceMappingImageNames scan " + mapping);
      for (var i = mapping.length; i > 0; i--) {
            // console.writeln("replaceMappingImageNames scan " + mapping);
            for (var n = 0; n < mapping.length; n++) {
                  if (mapping.substring(n, n+1) == from) {
                        var replace = true;
                        if (n > 0 && this.isVariableChar(mapping.substring(n-1, n))) {
                              // nothing to replace
                              //console.writeln("replaceMappingImageNames letter before " + from);
                              replace = false;
                        } else if (n < mapping.length-1 && this.isVariableChar(mapping.substring(n+1, n+2))) {
                              // nothing to replace
                              //console.writeln("replaceMappingImageNames letter after " + from);
                              replace = false;
                        }
                        if (replace) {
                              if (check_allfilesarr != null) {
                                    this.ensureLightImages(from, check_allfilesarr);
                              } else if (images != null) {
                                    var to_id = to;
                                    this.ensureLightImageWindow(to_id, ext);
                                    this.add_missing_image(images, to_id);
                              }
                              mapping = mapping.substring(0, n) + to + ext + mapping.substring(n+1);
                              //console.writeln("replaceMappingImageNames mapped to " + mapping);
                              break;
                        }
                  }
            }
            if (n == mapping.length) {
                  // all replaced
                  console.writeln("replaceMappingImageNames, mapped to " + mapping);
                  return mapping;
            }
      }
      console.writeln("replaceMappingImageNames, too many loop iterations, mapped to " + mapping);
      return mapping;
}

/* Replace tag "from" with real image name "to" with _map added to the end (H -> Integration_H_map) . 
 * Images names listed in the mapping are put into images array without _map added (Integration_H).
 */
replaceMappingImageNames(mapping, from, to, images, check_allfilesarr)
{
      var new_mapping = this.replaceMappingImageNamesExt(mapping.mapping, from, to, "_map", images, check_allfilesarr);
      if (new_mapping != mapping.mapping) {
            // We added filter "from" to the mapping
            mapping.filters += from;
      }
      mapping.mapping = new_mapping;
      return mapping;
}

/* Get custom channel mapping and replace target images with real names.
 * Tag is changed to a real image name with _map added to the end (H -> Integration_H_map) . 
 * Image names listed in the mapping are put into images array without _map added (Integration_H).
 */
mapCustomAndReplaceImageNames(targetChannel, images, check_allfilesarr)
{
      switch (targetChannel) {
            case 'R':
                  if (this.local_R_mapping == 'Auto') {
                        this.util.throwFatalError("Cannot use 'Auto' mapping for R channel");
                  }
                  var mapping = { mapping: this.local_R_mapping, filters: "" };
                  break;
            case 'G':
                  if (this.local_G_mapping == 'Auto') {
                        this.util.throwFatalError("Cannot use 'Auto' mapping for G channel");
                  }
                  var mapping = { mapping: this.local_G_mapping, filters: "" };
                  break;
            case 'B':
                  if (this.local_B_mapping == 'Auto') {
                        this.util.throwFatalError("Cannot use 'Auto' mapping for B channel");
                  }
                  var mapping = { mapping: this.local_B_mapping, filters: "" };
                  break;
            case 'L':
                  if (this.local_L_mapping == 'Auto') {
                        this.util.throwFatalError("Cannot use 'Auto' mapping for L channel");
                  }
                  var mapping = { mapping: this.local_L_mapping, filters: "" };
                  break;
            default:
                  console.writeln("ERROR: mapCustomAndReplaceImageNames " + targetChannel);
                  return null;
      }
      if (check_allfilesarr == null && !this.global.get_flowchart_data) {
            console.writeln("mapCustomAndReplaceImageNames " + targetChannel + " using " + mapping.mapping);
      }
      /* Replace letters with actual image identifiers. */
      mapping = this.replaceMappingImageNames(mapping, "L", this.ppar.win_prefix + "Integration_L", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "R", this.ppar.win_prefix + "Integration_R", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "G", this.ppar.win_prefix + "Integration_G", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "B", this.ppar.win_prefix + "Integration_B", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "H", this.ppar.win_prefix + "Integration_H", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "S", this.ppar.win_prefix + "Integration_S", images, check_allfilesarr);
      mapping = this.replaceMappingImageNames(mapping, "O", this.ppar.win_prefix + "Integration_O", images, check_allfilesarr);

      if (check_allfilesarr == null && !this.global.get_flowchart_data) {
            console.writeln("mapCustomAndReplaceImageNames:converted mapping " + mapping.mapping + ", filters " + mapping.filters);
      }

      return mapping;
}

/* Run single expression PixelMath and optionally create new image. */
runPixelMathSingleMappingEx(id, reason, mapping, createNewImage, symbols, rescale, no_status_info, show_flowchart = true)
{
      if (!no_status_info) {
            this.util.addProcessingStepAndStatusInfo("Run PixelMath single mapping");
      }
      console.writeln("runPixelMathSingleMapping " + mapping);

      var idWin = this.util.findWindow(id);
      if (idWin == null) {
            console.writeln("ERROR: No reference window found for PixelMath");
      }

      if (createNewImage) {
            var targetFITSKeywords = this.getTargetFITSKeywordsForPixelmath(idWin);
      }
      if (reason != "from_lights") {
            var node = this.flowchart.flowchartOperation("PixelMath:" + reason);
      } else {
            var node = null;
      }

      this.util.printMemoryStatus("Before PixelMath " + reason);

      var P = new PixelMath;
      P.expression = mapping;
      if (symbols) {
            P.symbols = symbols;
      }
      P.createNewImage = createNewImage;
      P.showNewImage = false;
      P.newImageId = id + "_pm";
      if (rescale) {
            P.rescale = true;
      }

      idWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(idWin.mainView);
      idWin.mainView.endProcess();

      this.util.printMemoryStatus("After PixelMath " + reason);

      if (createNewImage) {
            var new_win = this.util.findWindow(P.newImageId);
            this.setTargetFITSKeywordsForPixelmath(new_win, targetFITSKeywords);
            if (this.global.pixinsight_version_num >= 1080902) {
                  new_win.copyAstrometricSolution(idWin);
            }
      } else {
            var new_win = idWin;
      }
      this.printAndSaveProcessValues(P, reason, idWin.mainView.id);
      this.engine_end_process(node, new_win, "PixelMath:" + reason, false);

      this.setAutoIntegrateVersionIfNeeded(this.util.findWindow(P.newImageId));

      this.util.printMemoryStatus("End runPixelMathSingleMappingEx");

      return P.newImageId;
}

/* Run single expression PixelMath and create new image. */
runPixelMathSingleMapping(id, reason, mapping)
{
      return this.runPixelMathSingleMappingEx(id, reason, mapping, true);
}

/* Run RGB channel combination using PixelMath. 
   If we have newId we create a new image. If newId is null we
   replace target image.
*/
runPixelMathRGBMapping(newId, idWin, mapping_R, mapping_G, mapping_B)
{
      this.util.addProcessingStepAndStatusInfo("Run PixelMath RGB mapping");
      console.writeln("runPixelMathRGBMapping R " + mapping_R + " G " + mapping_G + " B " + mapping_B);

      if (idWin == null) {
            console.writeln("ERROR: runPixelMathRGBMapping, no image window found for PixelMath");
      }

      if (newId != null) {
            var targetFITSKeywords = this.getTargetFITSKeywordsForPixelmath(idWin);
      }
      var channels_from_mappings = this.findChannelsFromMappings([mapping_R, mapping_G, mapping_B]);
      var node = this.flowchart.flowchartOperation("PixelMath:combine RGB" + channels_from_mappings);

      var P = new PixelMath;
      P.expression = mapping_R;
      P.expression1 = mapping_G;
      P.expression2 = mapping_B;
      P.useSingleExpression = false;
      P.showNewImage = true;
      if (newId != null) {
            P.createNewImage = true;
            P.newImageId = newId;
      } else {
            P.createNewImage = false;
            P.newImageId = "";
      }
      P.newImageColorSpace = PixelMath.RGB;
      P.newImageSampleFormat = PixelMath.SameAsTarget;

      idWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(idWin.mainView);
      idWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "RGB", idWin.mainView.id);
      if (newId != null) {
            var new_win = this.util.findWindow(newId);
      } else {
            var new_win = idWin;
      }
      if (newId != null) {
            this.setTargetFITSKeywordsForPixelmath(new_win, targetFITSKeywords);
            if (this.global.pixinsight_version_num >= 1080902) {
                  new_win.copyAstrometricSolution(idWin);
            }
      }
      this.engine_end_process(node, new_win, "PixelMath:combine RGB" + channels_from_mappings);

      this.setAutoIntegrateVersionIfNeeded(new_win);
      this.setImagetypKeyword(new_win, "Master light");

      return newId;
}

/* Run RGB channel combination using PixelMath. 
   We find reference image from existing images.
   We always create a new image.
*/
runPixelMathRGBMappingFindRef(newId, mapping_R, mapping_G, mapping_B, channels_from_mappings = null)
{
      this.util.addProcessingStepAndStatusInfo("Run PixelMath RGB mapping");

      var idWin = null;

      var reference_images = [ "Integration_H", "Integration_S", "Integration_O" ];

      for (var i = 0; i < reference_images.length && idWin == null; i++) {
            // Try to find idWin from reference images
            var refId = reference_images[i];
            refId = refId + "_map";
            idWin = this.findWindowCheckBaseNameIf(refId, this.global.run_auto_continue);
      }
      if (idWin == null) {
            console.writeln("ERROR: No reference window found for PixelMath");
      }
      if (channels_from_mappings == null) {
            // Find channels from mappings
            channels_from_mappings = this.findChannelsFromMappings([mapping_R, mapping_G, mapping_B]);
      }
      var node = this.flowchart.flowchartOperation("PixelMath:combine RGB" + channels_from_mappings);

      var targetFITSKeywords = this.getTargetFITSKeywordsForPixelmath(idWin);

      var P = new PixelMath;
      P.expression = mapping_R;
      P.expression1 = mapping_G;
      P.expression2 = mapping_B;
      P.useSingleExpression = false;
      P.showNewImage = true;
      P.createNewImage = true;
      P.newImageId = newId;
      P.newImageColorSpace = PixelMath.RGB;

      idWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(idWin.mainView);
      idWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "RGB", idWin.mainView.id);
      var new_win = this.util.findWindow(newId);
      if (this.global.pixinsight_version_num >= 1080902) {
            new_win.copyAstrometricSolution(idWin);
      }
      this.setTargetFITSKeywordsForPixelmath(new_win, targetFITSKeywords);
      this.engine_end_process(node, new_win, "PixelMath:combine RGB" + channels_from_mappings);

      this.setAutoIntegrateVersionIfNeeded(new_win);

      return newId;
}

linearFitArray(refimage, targetimages, add_to_flowchart = false)
{
      console.writeln("linearFitArray");
      if (add_to_flowchart) {
            var node = this.flowchart.flowchartOperation("LinearFit");
      } else {
            var node = null;
      }
      for (var i = 0; i < targetimages.length; i++) {
            if (targetimages[i] != null && targetimages[i] != refimage) {
                  this.linearFitImage(refimage, targetimages[i]);
            }
      }
      this.engine_end_process(node, null, "", false);
}

// Return statistics used by narrowband normalization.
//
// Average positive deviation from the median (apdev) is calculated from pixels
// between the median and the 99.5th percentile. NarrowbandNormalization is normally
// used on starless images but here channels still have stars. Stars are bright also
// in OIII and they would dominate apdev, making OIII look almost as strong as Ha.
// For example with Seestar dual-band data apdev O/H ratio was 0.85 with all pixels
// and 0.67 when the brightest 0.5% of pixels were excluded. Results are stable
// with values between 99.5 and 95.
narrowbandNormalizationStats(id)
{
      var image = ImageWindow.windowById(id).mainView.image;
      var samples = new Float32Array(image.width * image.height);
      image.getSamples(samples, new Rect(0, 0, image.width, image.height), 0);
      samples.sort();

      var n = samples.length;
      var median = samples[Math.floor(n / 2)];
      var minimum = samples[0];
      var high_index = Math.min(n - 1, Math.floor(n * 0.995));
      // Half of the pixels are above the median so the mean of pixels
      // above the median is two times the sum divided by all pixels.
      var sum = 0;
      for (var i = Math.floor(n / 2); i <= high_index; i++) {
            sum += samples[i] - median;
      }
      var apdev = 2 * sum / n;
      return { median: median, minimum: minimum, apdev: apdev, high: samples[high_index] };
}

// Background point and unscreened average positive deviation for narrowband normalization.
narrowbandNormalizationUnscreened(stats, shadow_point)
{
      var bp = stats.minimum * (1 - shadow_point) + stats.median * shadow_point;
      var U = ((stats.median + stats.apdev) - bp) / (1 - bp);
      return { bp: bp, U: U };
}

// Find sky areas of an image. Returns rectangles of the darkest tenth of the tiles in a 32x32 grid.
// Outermost tiles are skipped to avoid stacking edges.
narrowbandNormalizationSkyAreas(id)
{
      const grid = 32;
      var image = ImageWindow.windowById(id).mainView.image;
      var w = Math.floor(image.width / grid);
      var h = Math.floor(image.height / grid);
      if (w < 4 || h < 4) {
            return [];
      }
      var tiles = [];
      for (var ty = 1; ty < grid - 1; ty++) {
            for (var tx = 1; tx < grid - 1; tx++) {
                  var rect = new Rect(tx * w, ty * h, (tx + 1) * w, (ty + 1) * h);
                  var median = 0;
                  for (var c = 0; c < image.numberOfChannels; c++) {
                        median += image.median(rect, c, c);
                  }
                  tiles.push({ rect: rect, median: median });
            }
      }
      tiles.sort((a, b) => a.median - b.median);
      return tiles.slice(0, Math.ceil(tiles.length * 0.1)).map((t) => t.rect);
}

// Mean level of the sky areas without stars. Mean is used instead of median since normalization
// stretches only the upper half of the noise. It raises the mean level, that is seen as
// the background color after noise reduction, but does not change the median much.
narrowbandNormalizationSkyMean(id, areas, channel = 0)
{
      var image = ImageWindow.windowById(id).mainView.image;
      var sum = 0;
      var count = 0;
      for (var i = 0; i < areas.length; i++) {
            var samples = new Float32Array(areas[i].width * areas[i].height);
            image.getSamples(samples, areas[i], channel);
            var median = image.median(areas[i], channel, channel);
            var limit = 4 * 1.4826 * image.MAD(median, areas[i], channel, channel);
            for (var j = 0; j < samples.length; j++) {
                  if (Math.abs(samples[j] - median) <= limit) {
                        sum += samples[j];
                        count++;
                  }
            }
      }
      return count > 0 ? sum / count : null;
}

// Match sky levels of G and B channels to the R channel in a linear RGB image that is
// combined from normalized channels. Normalization makes the sky noise of O and S
// uneven, so noise reduction moves their sky level a little from the mean level that
// was matched to H. Without this HOO images got a slightly red sky.
narrowbandNormalizationMatchRGBSky(win)
{
      if (!this.util.findKeywordName(win, "AutoNBNormalization") || win.mainView.image.numberOfChannels != 3) {
            return;
      }
      var id = win.mainView.id;
      var areas = this.narrowbandNormalizationSkyAreas(id);
      var levels = [ 0, 1, 2 ].map((c) => this.narrowbandNormalizationSkyMean(id, areas, c));
      if (levels.some((l) => l == null)) {
            return;
      }
      this.util.addProcessingStepAndStatusInfo("Narrowband normalization, match sky levels on " + id);
      console.writeln("narrowbandNormalizationMatchRGBSky, sky levels " + levels.join(", "));

      var P = new PixelMath;
      P.expression = "$T";
      P.expression1 = "$T + (" + (levels[0] - levels[1]) + ")";
      P.expression2 = "$T + (" + (levels[0] - levels[2]) + ")";
      P.useSingleExpression = false;
      P.createNewImage = false;
      P.truncate = true;

      win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(win.mainView);
      win.mainView.endProcess();

      this.printAndSaveProcessValues(P, "NBN_sky_RGB", id);
}

/* Narrowband normalization of channel images. Based on the NarrowbandNormalization
 * process by Bill Blanshan and Mike Cranfield, as described in its documentation.
 * Unlike in the original, the brightest pixels are excluded from the statistics
 * to reduce the effect of stars, see narrowbandNormalizationStats.
 *
 * O and S channels are balanced against the H channel. Values below the background
 * point are left unchanged. Values above it are stretched with a midtones transfer
 * function so that the average positive deviation from the median matches the H channel.
 * Optional boost values adjust the result for O and S.
 *
 * With linear data channel sky backgrounds are first matched to the H channel sky
 * background. Otherwise a linked stretch after combining would leave a color cast in
 * the background. Sky background is used instead of the image median since the median
 * includes nebula. For example with Seestar dual-band data Ha nebula covered more of
 * the image than OIII, and matching medians left OIII background above Ha background
 * which gave a cyan background after noise reduction and stretch.
 * Stretched channels already have similar backgrounds.
 *
 * Normalization raises the mean sky level of O and S because only pixels above the
 * background point are stretched. That gave a teal background, so the sky level is
 * matched again after normalization. With linear data it is matched to the H channel
 * and with stretched data to the level before normalization. With linear data the
 * final match is done after noise reduction, see narrowbandNormalizationMatchRGBSky.
 */
narrowbandNormalization(images, linear_data)
{
      var ref_id = null;
      for (var i = 0; i < images.length; i++) {
            if (images[i] != null && this.findChannelFromName(images[i]) == 'H') {
                  ref_id = images[i];
                  break;
            }
      }
      if (ref_id == null) {
            console.writeln("narrowbandNormalization, no H channel image, skip normalization");
            return;
      }
      var targets = [];
      for (var i = 0; i < images.length; i++) {
            if (images[i] == null || images[i] == ref_id) {
                  continue;
            }
            var channel = this.findChannelFromName(images[i]);
            if (channel == 'O' || channel == 'S') {
                  targets[targets.length] = images[i];
            }
      }
      if (targets.length == 0) {
            console.writeln("narrowbandNormalization, no O or S channel images, skip normalization");
            return;
      }

      this.util.addProcessingStepAndStatusInfo("Narrowband normalization using " + ref_id + (linear_data ? ", linear data" : ", stretched data"));
      var node = this.flowchart.flowchartOperation("NarrowbandNormalization");

      if (this.global.get_flowchart_data) {
            return;
      }

      var shadow_point = this.par.narrowband_normalization_shadow_point.val;
      var ref_stats = this.narrowbandNormalizationStats(ref_id);
      var ref_u = this.narrowbandNormalizationUnscreened(ref_stats, shadow_point);
      var ref_sky = linear_data ? this.analyzeSkyFraction(ImageWindow.windowById(ref_id)) : null;
      console.writeln("narrowbandNormalization, " + ref_id + " median " + ref_stats.median + ", min " + ref_stats.minimum +
                      ", apdev " + ref_stats.apdev + ", p99.5 " + ref_stats.high + ", bp " + ref_u.bp + ", U " + ref_u.U +
                      (ref_sky != null ? ", sky " + ref_sky.background : ""));

      var sky_areas = this.narrowbandNormalizationSkyAreas(ref_id);
      var ref_sky_mean = this.narrowbandNormalizationSkyMean(ref_id, sky_areas);

      for (var i = 0; i < targets.length; i++) {
            var id = targets[i];
            var channel = this.findChannelFromName(id);
            var stats = this.narrowbandNormalizationStats(id);
            if (linear_data) {
                  // Match the sky background to the reference sky background,
                  // or the median if sky background is not available
                  var sky = ref_sky != null ? this.analyzeSkyFraction(ImageWindow.windowById(id)) : null;
                  if (sky != null) {
                        var offset = ref_sky.background - sky.background;
                        console.writeln("narrowbandNormalization, " + id + " sky " + sky.background);
                  } else {
                        console.writeln("narrowbandNormalization, " + id + " sky background not available, match medians");
                        var offset = ref_stats.median - stats.median;
                  }
                  stats.median = stats.median + offset;
                  stats.minimum = Math.max(0, stats.minimum + offset);
            } else {
                  var offset = 0;
            }
            var u = this.narrowbandNormalizationUnscreened(stats, shadow_point);
            if (u.U <= 0 || ref_u.U <= 0 || u.bp >= 1) {
                  console.writeln("narrowbandNormalization, " + id + " no signal above background, skip");
                  continue;
            }
            var m = (u.U * (1 - ref_u.U)) / (u.U - 2 * u.U * ref_u.U + ref_u.U);
            var boost = channel == 'O' ? this.par.narrowband_normalization_oiii_boost.val : this.par.narrowband_normalization_sii_boost.val;
            if (boost > 0) {
                  m = m / boost;
            }
            m = Math.min(Math.max(m, 0.00001), 0.99999);
            console.writeln("narrowbandNormalization, " + id + " median " + stats.median + ", min " + stats.minimum +
                            ", apdev " + stats.apdev + ", p99.5 " + stats.high + ", bp " + u.bp + ", U " + u.U + ", offset " + offset +
                            ", boost " + boost + ", m " + m);

            var P = new PixelMath;
            var bp = "(" + u.bp + ")";
            P.expression = "v = $T + (" + offset + "); " +
                           "iif(v < " + bp + ", v, 1 - (1 - mtf((" + m + "), (v - " + bp + ") / (1 - " + bp + "))) * (1 - " + bp + "))";
            P.symbols = "v";
            P.useSingleExpression = true;
            P.createNewImage = false;
            P.truncate = true;

            var target_sky_mean = linear_data ? ref_sky_mean : this.narrowbandNormalizationSkyMean(id, sky_areas);

            var win = ImageWindow.windowById(id);
            win.mainView.beginProcess(UndoFlag.NoSwapFile);
            P.executeOn(win.mainView);
            win.mainView.endProcess();

            this.printAndSaveProcessValues(P, "NBN_" + channel, id);

            var sky_mean = this.narrowbandNormalizationSkyMean(id, sky_areas);
            if (sky_mean != null && target_sky_mean != null) {
                  // Match the sky level again after normalization
                  console.writeln("narrowbandNormalization, " + id + " sky mean after normalization " + sky_mean + ", match to " + target_sky_mean);
                  var P = new PixelMath;
                  P.expression = "$T + (" + (target_sky_mean - sky_mean) + ")";
                  P.useSingleExpression = true;
                  P.createNewImage = false;
                  P.truncate = true;
                  win.mainView.beginProcess(UndoFlag.NoSwapFile);
                  P.executeOn(win.mainView);
                  win.mainView.endProcess();
                  this.printAndSaveProcessValues(P, "NBN_sky_" + channel, id);
            }
            this.util.setFITSKeyword(win, "AutoNBNormalization", "true", "Narrowband normalization was done by AutoIntegrate");
      }
      this.util.setFITSKeyword(ImageWindow.windowById(ref_id), "AutoNBNormalization", "true", "Narrowband normalization was done by AutoIntegrate");

      this.engine_end_process(node, null, "", false);
}

arrayFindImage(images, image)
{
      for (var i = 0; i < images.length; i++) {
            if (images[i] == image) {
                  return true;
            }
      }
      return false;
}

arrayAppendCheckDuplicates(images, appimages)
{
      for (var i = 0; i < appimages.length; i++) {
            if (!this.arrayFindImage(images, appimages[i])) {
                  images[images.length] = appimages[i];
            }
      }
}

findReferenceImageForLinearFit(images, suggestion)
{
      var refimage = null;
      var refvalue = null;
      console.writeln("findReferenceImageForLinearFit: suggestion " + suggestion);
      if (suggestion == "Min") {
            for (var i = 0; i < images.length; i++) {
                  if (images[i] == null) {
                        // For example Luminance may be missing sometimes
                        continue;
                  }
                  var win = ImageWindow.windowById(images[i]);
                  var current_value = win.mainView.computeOrFetchProperty("Median").at(0);
                  console.writeln("findReferenceImageForLinearFit " + images[i] + " " + current_value);
                  if (refimage == null || current_value < refvalue) {
                        refimage = images[i];
                        refvalue = current_value;
                  }
            }
      } else if (suggestion == "Max") {
            for (var i = 0; i < images.length; i++) {
                  if (images[i] == null) {
                        // For example Luminance may be missing sometimes
                        continue;
                  }
                  var win = ImageWindow.windowById(images[i]);
                  var current_value = win.mainView.computeOrFetchProperty("Median").at(0);
                  console.writeln("findReferenceImageForLinearFit " + images[i] + " " + current_value);
                  if (refimage == null || current_value > refvalue) {
                        refimage = images[i];
                        refvalue = current_value;
                  }
            }
      } else {
            this.util.throwFatalError("Unknown linear fit reference image suggestion " + suggestion);
      }
      console.writeln("findReferenceImageForLinearFit: refimage " + refimage);
      return refimage;
}

findLinearFitHSOMapRefimage(images, suggestion)
{
      var refimage;
      console.writeln("findLinearFitHSOMapRefimage");
      if (suggestion == "Auto") {
            suggestion = "Min";
      }
      if (suggestion == "Min" || suggestion == "Max") {
            refimage = this.findReferenceImageForLinearFit(images, suggestion);
      } else {
            refimage = this.ppar.win_prefix + "Integration_" + suggestion + "_map";
            if (this.arrayFindImage(images, refimage)) {
                  return(refimage);
            }
            this.util.throwFatalError("Could not find linear fit reference image " + suggestion);
      }
      // Just pick something
      return(images[0]);
}

remove_stars_for_RGB_stars()
{
      let is_some_remove_stars_option = this.par.remove_stars_channel.val
                                        || this.par.remove_stars_before_stretch.val
                                        || this.par.remove_stars_stretched.val
                                        || this.par.remove_stars_light.val;

      
      return this.local_RGB_stars && !is_some_remove_stars_option;
}

/* Process channel image for channel specific steps.
 * This is called from:
 *    this.mapLRGBchannels for normal LRGB images
 *    this.mapRGBchannel when mixing LRGB and narrowband
 *    customMapping for narrowband images
 */
processChannelImage(image_id, is_luminance)
{
      console.writeln("processChannelImage " + image_id);
      if (image_id == null) {
            // could be true for luminance
            return;
      }
      if (this.par.GC_before_channel_combination.val) {
            if (this.par.smoothbackground.val > 0) {
                  this.smoothBackgroundBeforeGC(this.util.findWindow(image_id), this.par.smoothbackground.val, true);
            }
            // Optionally do GC on channel images
            this.runGradientCorrectionBeforeChannelCombination(image_id);
      }

      if (this.par.remove_stars_channel.val) {
            // Remove stars from channel images
            if (is_luminance) {
                  this.removeStars(this.util.findWindow(image_id), true, false, null, null, this.par.unscreen_stars.val);
            } else {
                  // For RGB channels we collect stars images into this.RGB_stars_channel_ids
                  this.removeStars(this.util.findWindow(image_id), true, true, this.RGB_stars_channel_ids, null, this.par.unscreen_stars.val);
            }
      }
}

findChannelFromName3(name)
{
      if (name.endsWith("_R")) {
            return 'R';
      } else if (name.endsWith("_G")) {
            return 'G';
      } else if (name.endsWith("_B")) {
            return 'B';
      } else if (name.endsWith("_H")) {
            return 'H';
      } else if (name.endsWith("_S")) {
            return 'S';
      } else if (name.endsWith("_O")) {
            return 'O';
      } else if (name.endsWith("_C")) {
            return 'C';
      } else if (name.endsWith("_L")) {
            return 'L';
      } else {
            console.writeln("findChannelFromName, unknown channel " + name);
            return name;
      }

}
findChannelFromName2(name)
{
      if (name.indexOf("_R_") != -1) {
            return 'R';
      } else if (name.indexOf("_G_") != -1) {
            return 'G';
      } else if (name.indexOf("_B_") != -1) {
            return 'B';
      } else if (name.indexOf("_H_") != -1) {
            return 'H';
      } else if (name.indexOf("_S_") != -1) {
            return 'S';
      } else if (name.indexOf("_O_") != -1) {
            return 'O';
      } else if (name.indexOf("_C_") != -1) {
            return 'C';
      } else if (name.indexOf("_L_") != -1) {
            return 'L';
      } else {
            return this.findChannelFromName3(name);
      }
}

findChannelFromName(name)
{
      if (name.indexOf("_R_map") != -1) {
            return 'R';
      } else if (name.indexOf("_G_map") != -1) {
            return 'G';
      } else if (name.indexOf("_B_map") != -1) {
            return 'B';
      } else if (name.indexOf("_H_map") != -1) {
            return 'H';
      } else if (name.indexOf("_S_map") != -1) {
            return 'S';
      } else if (name.indexOf("_O_map") != -1) {
            return 'O';
      } else if (name.indexOf("_C_map") != -1) {
            return 'C';
      } else if (name.indexOf("_L_map") != -1) {
            return 'L';
      } else {
            return this.findChannelFromName2(name);
      }
}

findChannelFromNameIf(name)
{
      var ch = this.findChannelFromName(name);
      if (ch == name) {
            if (name.indexOf("RGB") != -1) {
                  return 'RGB';
            } else {
                  return name;
            }
      } else {
            return ch;
      }
}


findChannelsFromOneMapping(onemapping)
{
      // Split onemapping text to image names
      // Then for each image name find onemapping and discard duplicates
      console.writeln("findChannelsFromOneMapping: " + onemapping);
      var image_names = onemapping.split(", +");
      var unique_names = [];
      for (var i = 0; i < image_names.length; i++) {
            console.writeln("findChannelsFromOneMapping, image name " + image_names[i]);
            var name = image_names[i].trim();
            var channel = this.findChannelFromName(name);
            if (channel != null && unique_names.indexOf(channel) == -1) {
                  unique_names.push(channel);
            }
      }
      console.writeln("findChannelsFromOneMapping, unique names " + unique_names);
      return unique_names;
}

// Find channels from narrowband mappings
// We assume that mappings are in channel order R, G, B
// If all R, G and B channels are found in narrowband mappings
// we return the palette name, otherwise we return channels as text
// Note that the returnd text has a spece added at the beginning if
// a non-empty text is returned.
findChannelsFromMappings(mappings)
{
      console.writeln("findChannelsFromMappings, mappings " + mappings);

      if (mappings.length == 3) {
            // First check is mappings channels mach to predined mappings in this.global.narrowBandPalettes
            // We assume that mappings are in channel order R, G, B
            for (var j = 0; j < this.global.narrowBandPalettes.length; j++) {
                  if (mappings[0] == this.global.narrowBandPalettes[j].R 
                      && mappings[1] == this.global.narrowBandPalettes[j].G
                      && mappings[2] == this.global.narrowBandPalettes[j].B) 
                  {
                        // We have a match, use the palette name
                        console.writeln("findChannelsFromMappings, found narrowband palette " + this.global.narrowBandPalettes[j].name);
                        return ' ' + this.global.narrowBandPalettes[j].name;
                  }
            }
      }

      // Find invidual channels from mapping text.
      var channels = [];
      for (var i = 0; i < mappings.length; i++) {
            // Find channels from single mapping and save new ones to channels
            var unique_names = this.findChannelsFromOneMapping(mappings[i]);
            for (var j = 0; j < unique_names.length; j++) {
                  if (unique_names[j] != null && channels.indexOf(unique_names[j]) == -1) {
                        channels.push(unique_names[j]);
                  }
            }
      }
      if (channels.length == 0) {
            console.writeln("findChannelsFromMappings, no valid channels found");
            return "";
      } else {
            // Return channels as text
            return ' (channels:' + channels.join(",") + ')';
      }
}


/* Copy images with _map name so we do not change the original
 * images (Integration_H -> Integration_H_map).
 */
copyToMapImages(images)
{
      console.writeln("copyToMapImages");
      var update_preview = false;
      for (var i = 0; i < images.length; i++) {
            if (this.ppar.win_prefix != '' && images[i].startsWith(this.ppar.win_prefix)) {
                  var basename = images[i].substring(this.ppar.win_prefix.length);
            } else if (this.ppar.autocontinue_win_prefix != '' && images[i].startsWith(this.ppar.autocontinue_win_prefix)) {
                  var basename = images[i].substring(this.ppar.autocontinue_win_prefix.length);
            } else {
                  var basename = images[i];
            }
            if (basename.endsWith("_crop")) {
                  var copyname = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(basename, ["_crop"], "_map"));
            } else {
                  var copyname = this.util.ensure_win_prefix(basename + "_map");
            }
            if (!copyname.endsWith("_map")) {
                  this.util.throwFatalError("copyToMapImages bad copyname " + copyname);
            }
            if (this.util.findWindow(copyname) == null) {
                  if (!this.global.get_flowchart_data) {
                        console.writeln("copy from " + images[i] + " to " + copyname);
                  }
                  var imgWin = this.util.copyWindow(
                                    this.findWindowNoPrefixIf(images[i], this.global.run_auto_continue), 
                                    copyname);
                  this.global.temporary_windows[this.global.temporary_windows.length] = copyname;
                  if (this.par.fast_mode.val) {
                        var binning = this.getFastModeBinning(imgWin);
                        if (binning > 1) {
                              console.writeln("copyToMapImages, binning " + binning + " for " + copyname);
                              this.runBinning(imgWin, binning);
                              // Update preview to a smaller image
                              update_preview = true;
                        }
                  }
            } else {
                  console.writeln("map image " + copyname + " already copied");
            }
            images[i] = copyname;
      }
      if (update_preview) {
            // Try to find image with "_L_" or "_H_" in the name
            for (var i = 0; i < images.length; i++) {
                  if (images[i].indexOf("_L_") != -1 || images[i].indexOf("_H_") != -1) {
                        this.guiUpdatePreviewId(images[i]);
                        update_preview = false;
                        break;
                  }
            }
            if (update_preview) {
                  // Update preview to the first image
                  this.guiUpdatePreviewId(images[0]);
            }
      }
}

copyOneProcessedToMapImage(id)
{
      if (id == null) {
            return null;
      }

      var copyname = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(id, ["_processed"], "_map"));

      this.util.copyWindow(this.util.findWindow(id), copyname);
      this.global.temporary_windows[this.global.temporary_windows.length] = copyname;

      return copyname;
}

copyProcessedToMapImages(images)
{
      var copied_images = [];
      for (var i = 0; i < images.length; i++) {
            copied_images[i] = this.copyOneProcessedToMapImage(images[i]);
      }
      return copied_images;
}

mapRGBchannel(images, refimage, mapping, is_luminance, name)
{
      console.writeln("mapRGBchannel, refimage " + refimage + ", mapping " + mapping);
      // Copy files to _map names to avoid changing original files.
      // We close these images at the end as next call may want to use the
      // same image names.

      this.flowchart.flowchartChildBegin(name);

      this.copyToMapImages(images);

      if (images.length > 1) {
            // we have multiple channels in images array
            this.flowchart.flowchartParentBegin(name);
      }

      for (var i = 0; i < images.length; i++) {
            if (images.length > 1) {
                  this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
            }
            this.cropImageIf(images[i]);
            this.processChannelImage(images[i], is_luminance);
            if (images.length > 1) {
                  this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
            }
      }

      if (images.length > 1) {
            this.flowchart.flowchartParentEnd(name);
      }

      refimage = refimage + "_map";
      console.writeln("mapRGBchannel, new refimage " + refimage);
      if (this.util.findWindow(refimage) == null) {
            refimage = images[0];
            console.writeln("mapRGBchannel, refimage from images[0] " + refimage);
      }
      if (images.length > 1) {
            // Run linear fit to match images before PixelMath
            // This done for each channel to match images before PixelMath
            var node = this.flowchart.flowchartOperation("LinearFit");
            this.linearFitArray(refimage, images);
            this.copyLinearFitReferenceImage(refimage);
            this.engine_end_process(node);
      }
      // create combined image
      var target_image = this.runPixelMathSingleMapping(refimage, "map " + name, mapping);

      // close all copied images as we may want use the same names in the next RGB round
      this.util.closeAllWindowsFromArray(images);

      this.flowchart.flowchartChildEnd(name);

      return target_image;
}

/* Check if noise reduction should be done.

 Parameter phase defines at which point this function is called:
 Possible values are:
 - 'channel':     noise reduction for individual RGB channels when using mono cameras
 - 'combined':    noise reduction for combined RGB image
 - 'processed':   noise reduction for processed RGB image, some processing is done 
                  for the image, like BlurXTerminator deconvolution
 - 'nonlinear':   noise reduction for nonlinear, or stretched, image

*/
checkNoiseReduction(image, phase)
{
      let noise_reduction = false;

      if (this.par.skip_noise_reduction.val) {
            console.writeln("checkNoiseReduction, " + image + ", " + phase, ", skip noise_reduction");
            return false;
      }
      switch (image) {
            case 'L':
                  if (this.is_color_files) {
                        this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                        this.util.throwFatalError("checkNoiseReduction bad combination, L+color/OSC");
                  }
                  if (this.par.luminance_noise_reduction_strength.val == 0) {
                        console.writeln("checkNoiseReduction, " + image + ", " + phase, ", luminance_noise_reduction_strength == 0");
                        return false;
                  }
                  switch (phase) {
                        case 'channel':
                              if (this.par.channel_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        case 'combined':
                              if (this.par.combined_image_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        case 'processed':
                              if (this.par.processed_image_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {       // Default for L
                                    noise_reduction = true;
                              }
                              break;
                        case 'nonlinear':
                              if (this.par.non_linear_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        default:
                              this.util.throwFatalError("checkNoiseReduction bad phase '" + phase + "' for " + image + " image");
                  }
                  break;
            case 'RGB':
                  if (this.is_color_files) {
                        this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                        this.util.throwFatalError("checkNoiseReduction bad combination, RGB+color/OSC");
                  }
                  if (this.par.noise_reduction_strength.val == 0) {
                        console.writeln("checkNoiseReduction, " + image + ", " + phase, ", noise_reduction_strength == 0");
                        return false;
                  }
                  switch (phase) {
                        case 'channel':
                              if (this.par.channel_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        case 'combined':
                              if (this.par.combined_image_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        case 'processed':
                              if (this.par.processed_image_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {       // Default for combined RGB
                                    noise_reduction = true;
                              }
                              break;
                        case 'nonlinear':
                              if (this.par.non_linear_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    // Auto select noise reduction for nonlinear images
                                    noise_reduction = false;
                              }
                              break;
                        default:
                              this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                              this.util.throwFatalError("checkNoiseReduction bad phase '" + phase + "' for " + image + " image");
                  }
                  break;
            case 'color':
                  if (!this.is_color_files) {
                        this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                        this.util.throwFatalError("checkNoiseReduction bad combination, color/OSC and nor color files");
                  }
                  if (this.par.noise_reduction_strength.val == 0) {
                        console.writeln("checkNoiseReduction, " + image + ", " + phase, ", noise_reduction_strength == 0");
                        return false;
                  }
                  switch (phase) {
                        case 'combined':
                              if (this.par.combined_image_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }
                              break;
                        case 'processed':
                              if (this.par.processed_image_noise_reduction.val) {       // Default for color/OSC image
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = true;
                              }     
                              break;
                        case 'nonlinear':
                              if (this.par.non_linear_noise_reduction.val) {
                                    noise_reduction = true;
                              } else if (this.par.auto_noise_reduction.val) {
                                    noise_reduction = false;
                              }     
                              break;
                        default:
                              this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                              this.util.throwFatalError("checkNoiseReduction bad phase '" + phase + "' for " + image + " image");
                  }
                  break;
            default:
                  this.util.throwFatalError("checkNoiseReduction bad parameters, image " + image + ", phase " + phase);
      }
      console.writeln("checkNoiseReduction, " + image + ", " + phase, ", noise_reduction " + noise_reduction);
      return noise_reduction;
}

luminanceNoiseReduction(imgWin, maskWin)
{
      if (imgWin == null) {
            return;
      }

      this.util.addProcessingStepAndStatusInfo("Reduce noise on luminance image " + imgWin.mainView.id);

      if (maskWin == null && !(this.par.use_noisexterminator.val || this.par.use_deepsnr.val || this.par.use_mldenoise.val)) {
            /* Create a temporary mask. */
            var temp_mask_win = this.createNewTempMaskFromLinearWin(imgWin, false);
            maskWin = temp_mask_win;
      } else {
            var temp_mask_win = null;
      }

      this.runNoiseReductionEx(imgWin, maskWin, this.par.luminance_noise_reduction_strength.val, true);
      this.guiUpdatePreviewWin(imgWin);

      if (temp_mask_win != null) {
            this.util.closeOneWindow(temp_mask_win);
      }
}

channelNoiseReduction(image_id)
{
      this.util.addProcessingStepAndStatusInfo("Reduce noise on channel image " + image_id);

      var image_win = this.util.findWindow(image_id);

      if (!(this.par.use_noisexterminator.val || this.par.use_deepsnr.val || this.par.use_mldenoise.val)) {
            /* Create a temporary mask. */
            var temp_mask_win = this.createNewTempMaskFromLinearWin(image_win, false);
      } else {
            var temp_mask_win = null;
      }

      this.runNoiseReductionEx(image_win, temp_mask_win, this.par.noise_reduction_strength.val, true);

      this.guiUpdatePreviewWin(image_win);

      if (temp_mask_win != null) {
            this.util.closeOneWindow(temp_mask_win);
      }
}

createNewStarXTerminator(star_mask, linear_data, from_lights, use_unscreen)
{
      if (this.global.get_flowchart_data) {
            return {};
      }
      var node = null;
      try {
            console.writeln("createNewStarXTerminator, linear_data " + linear_data + ", star_mask "+ star_mask + ", use_unscreen " + use_unscreen);
            var P = new StarXTerminator;
            // P.linear = linear_data;    Not needed in v2.0.0
            P.output_stars = star_mask;
            // AI model is selected by StarXTerminator
            if (this.par.starxterminator_large_overlap.val) {
                  console.writeln("createNewStarXTerminator, large overlap");
                  P.overlap = 0.50;
            }
            if (use_unscreen) {
                  P.unscreen = true;
            } else {
                  P.unscreen = false;
            }
            this.engine_end_process(node);
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("StarXTerminator failed");
            console.criticalln(err);
            this.util.addProcessingStep("Maybe StarXTerminator is not installed, AI is missing or platform is not supported");
            this.util.throwFatalError("StarXTerminator failed");
      }
      return P;
}

createNewStarNet2(star_mask, from_lights, use_unscreen)
{
      if (this.global.get_flowchart_data) {
            return {};
      }
      var node = null;
      try {
            console.writeln("createNewStarNet2, star_mask "+ star_mask + ", use_unscreen " + use_unscreen);
            var P = new StarNet2;
            if (star_mask) {
                  if (use_unscreen) {
                        P.unscreen = true;
                  } else {
                        P.mask = true;
                  }
            }
            P.linear = false;
            this.engine_end_process(node);
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("StarNet2 failed");
            console.criticalln(err);
            this.util.addProcessingStep("Maybe StarNet2 is not installed, weight files are missing or platform is not supported");
            this.util.throwFatalError("StarNet2 failed");
      }
      return P;
}

// Model path for built-in ML processes like MLDenoise and MLStarExtraction. Returns
// an empty string if the path is ignored for debugging, then the process default is used.
getMLModelPath(process_name, param)
{
      if (this.global.debug_ml_ignore_model_path) {
            console.warningln("Debug: " + process_name + " model path is ignored, modelPath is not set");
            return "";
      }
      if (param.val != "" && !File.exists(param.val)) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError(process_name + " model file does not exist: " + param.val);
      }
      return param.val;
}

// Number of concurrent GPU inference sessions for a built-in ML process.
// Fewer sessions use less GPU memory.
setMLGPUSessions(P, process_name, sessions)
{
      if (P.gpuSessions !== undefined) {
            console.writeln(process_name + " using " + sessions + " GPU sessions");
            P.gpuSessions = sessions;
      } else {
            console.writeln(process_name + " has no GPU sessions parameter");
      }
}

// Do not keep the inference session cached after a built-in ML process. A cached
// session keeps GPU memory reserved, and on GPUs with little memory the next ML
// process, BlurXTerminator or ImageSolver then fails or falls back to CPU.
disableMLInferenceCache(P, process_name)
{
      if (P.useCache !== undefined) {
            console.writeln(process_name + " inference cache disabled to free GPU memory after processing");
            P.useCache = false;
      } else {
            console.writeln(process_name + " has no inference cache parameter");
      }
}

// Model file from the process preferences. Starting from PixInsight 1.9.6 build 1725 (MachineLearning module 1.1.1)
// a new instance of MLDenoise or MLStarExtraction has the model file of the preferences
// in modelPath. Returns an empty string with older versions or if no model is selected.
getMLPreferencesModelPath(newProcess)
{
      try {
            var P = newProcess();
            return (P.modelPath == undefined || P.modelPath == null) ? "" : String(P.modelPath);
      } catch (e) {
            return "";
      }
}

// Returns true if model file is set for a built-in ML process, either in the script
// or in the process preferences, or model path is ignored for debugging
isMLModelSet(param, newProcess)
{
      if (this.global.debug_ml_ignore_model_path) {
            return true;
      }
      if (param.val != "") {
            return File.exists(param.val);
      }
      return this.getMLPreferencesModelPath(newProcess).length > 0;
}

// Check that a new ML process instance P has a model file. If model path is empty
// in the script, the model file of the process preferences is used.
checkMLModelPath(P, process_name, modelPath)
{
      if (modelPath != "" || this.global.debug_ml_ignore_model_path) {
            return;
      }
      if (P.modelPath.length > 0) {
            console.writeln(process_name + " using model file from " + process_name + " preferences: " + P.modelPath);
            return;
      }
      this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
      this.util.throwFatalError(process_name + " model file is not set. Set the model file in the Tools / " + process_name +
                                " section, or select it in the " + process_name + " preferences (wrench icon). " +
                                "Using the preferences needs PixInsight 1.9.6 build 1725 or newer.");
}

createNewMLStarExtraction(star_mask, linear_data)
{
      if (this.global.get_flowchart_data) {
            return {};
      }
      var modelPath = this.getMLModelPath("MLStarExtraction", this.par.mlstarextraction_model_path);
      try {
            console.writeln("createNewMLStarExtraction, linear_data " + linear_data + ", star_mask " + star_mask +
                            ", noise " + this.par.mlstarextraction_noise.val + ", model " + (modelPath == "" ? "default" : modelPath));
            var P = new MLStarExtraction;
            if (modelPath != "") {
                  P.modelPath = modelPath;
            }
            P.noise = this.par.mlstarextraction_noise.val;
            P.stars = star_mask;
            if (this.par.mlstarextraction_high_precision.val) {
                  if (MLStarExtraction.Precision_High === undefined) {
                        this.util.addWarningStatus("MLStarExtraction high precision inference is not available in this PixInsight version");
                  } else {
                        console.writeln("MLStarExtraction using high precision inference");
                        P.precision = MLStarExtraction.Precision_High;
                  }
            }
            this.setMLGPUSessions(P, "MLStarExtraction", this.par.mlstarextraction_gpu_sessions.val);
            this.disableMLInferenceCache(P, "MLStarExtraction");
            // Other settings use the MLStarExtraction default values.
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            console.criticalln("MLStarExtraction failed");
            console.criticalln(err);
            console.criticalln("Maybe MLStarExtraction is not available in this PixInsight version, MLStarExtraction model path is incorrect, AI is missing or platform is not supported");
            if (modelPath == "") {
                  console.criticalln("MLStarExtraction model path is empty");
            }
            this.util.throwFatalError("MLStarExtraction failed");
      }
      this.checkMLModelPath(P, "MLStarExtraction", modelPath);
      return P;
}

getStarMaskWin(imgWin, name)
{
      if (this.par.use_starxterminator.val || this.par.use_mlstarextraction.val) {
            var win_id = imgWin.mainView.id + "_stars";
            var win = this.util.findWindow(win_id);
            console.writeln("getStarMaskWin win_id " + win_id);
            if (win == null) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Could not find " + (this.par.use_starxterminator.val ? "StarXTerminator" : "MLStarExtraction") +
                                            " stars window " + win_id);
            }
            this.util.windowRename(win_id, name);
      } else {
            console.writeln("getStarMaskWin win_id " + ImageWindow.activeWindow.mainView.id);
            var win = ImageWindow.activeWindow;
            this.util.windowRename(win.mainView.id, name);
      }
      console.writeln("getStarMaskWin completed " + name);
      return win;
}

// Remove stars from an image. We save star mask for later processing and combining
// for star image.
removeStars(imgWin, linear_data, save_stars, save_array, stars_image_name, use_unscreen, from_lights)
{
      if (linear_data) {
            this.util.addProcessingStepAndStatusInfo("Remove stars from linear image " + imgWin.mainView.id);
      } else {
            this.util.addProcessingStepAndStatusInfo("Remove stars from non-linear image " + imgWin.mainView.id);
      }
      if (this.par.use_starxterminator.val) {
            var process_name = "StarXTerminator";
      } else if (this.par.use_starnet2.val) {
            var process_name = "StarNet2";
      } else if (this.par.use_mlstarextraction.val) {
            var process_name = "MLStarExtraction";
      } else {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("StarXTerminator, StarNet2 or MLStarExtraction must be selected to remove stars.");
      }

      if (!from_lights) {
            var node = this.flowchart.flowchartOperation(process_name);
      } else {
            var node = null;
      }

      if (linear_data && use_unscreen) {
            console.writeln("Not using unscreen for linear data");
            use_unscreen = false;
      }

      var create_star_mask = save_stars;
      // MLStarExtraction does not have an unscreen option, unscreen is done using PixelMath
      if (save_stars && use_unscreen && !this.par.use_starxterminator.val && !this.par.use_starnet2.val) {
            var originalwin_copy = this.util.copyWindow(imgWin, this.util.ensure_win_prefix(imgWin.mainView.id + "_tmp_original"));
            create_star_mask = false;
      }
      // StarNet2 is run on a delinearized image so also stars image from StarNet2 would be
      // delinearized. With linear data get stars as a difference of linear images.
      var starnet2_linear_stars = save_stars && linear_data && this.par.use_starnet2.val && !this.par.use_starxterminator.val;
      if (starnet2_linear_stars && !this.global.get_flowchart_data) {
            var originalwin_copy = this.util.copyWindow(imgWin, this.util.ensure_win_prefix(imgWin.mainView.id + "_tmp_original"));
            create_star_mask = false;
      }

      if (this.par.use_starxterminator.val) {
            this.util.addProcessingStep("Run StarXTerminator on " + imgWin.mainView.id);
            var P = this.createNewStarXTerminator(create_star_mask, linear_data, from_lights, use_unscreen);
      } else if (this.par.use_starnet2.val) {
            this.util.addProcessingStep("Run StarNet2 on " + imgWin.mainView.id);
            var P = this.createNewStarNet2(create_star_mask, from_lights, use_unscreen);
      } else if (this.par.use_mlstarextraction.val) {
            this.util.addProcessingStep("Run MLStarExtraction on " + imgWin.mainView.id);
            var P = this.createNewMLStarExtraction(create_star_mask, linear_data);
      } else {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("StarXTerminator, StarNet2 or MLStarExtraction must be selected to remove stars.");
      }

      if (this.par.use_starnet2.val && linear_data) {
            var median = this.delinearizeImage(imgWin, from_lights ? "from_lights" : "delinearize");
      }

      if (!this.global.get_flowchart_data) {
            /* Execute on image.
             */
            imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

            var succp = P.executeOn(imgWin.mainView, false);
            
            imgWin.mainView.endProcess();
            this.printAndSaveProcessValues(P, "", imgWin.mainView.id);
      } else {
            var succp = true;
      }

      if (this.par.use_starnet2.val && linear_data) {
            this.relinearizeImage(imgWin, median, from_lights ? "from_lights" : "relinearize");
      }

      this.engine_end_process(node, imgWin, process_name);

      if (!succp) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("Failed to remove stars!");
      }

      console.writeln(process_name + " completed");

      this.util.setFITSKeyword(imgWin, "AutoIntegrateStarless", "true", "Starless image created by AutoIntegrate");

      if (this.global.get_flowchart_data) {
            if (save_stars) {
                  let new_id = this.flowchartNewImage(imgWin, imgWin.mainView.id + "_stars");
                  let new_win = this.util.findWindow(new_id);
                  if (starnet2_linear_stars) {
                        let stars_node = this.flowchart.flowchartOperation("PixelMath:linear stars");
                        this.engine_end_process(stars_node, new_win, "PixelMath:linear stars", false);
                  } else if (use_unscreen && !this.par.use_starxterminator.val && !this.par.use_starnet2.val) {
                        let stars_node = this.flowchart.flowchartOperation("PixelMath:unscreen stars");
                        this.engine_end_process(stars_node, new_win, "PixelMath:unscreen stars", false);
                  }
                  this.util.setFITSKeyword(new_win, "AutoIntegrateStars", "true", "Stars image created by AutoIntegrate");
                  return new_win;
            } else {
                  return  null;
            }
      }

      this.guiUpdatePreviewWin(imgWin);

      if (save_stars) {
            if (stars_image_name == null) {
                  stars_image_name = imgWin.mainView.id + "_stars";
            }
            if (use_unscreen && !this.par.use_starxterminator.val && !this.par.use_starnet2.val) {
                  // Use unscreen method to get stars image as described by Russell Croman
                  console.writeln("removeStars use unscreen to get star image");
                  var id = this.runPixelMathSingleMappingEx(
                              imgWin.mainView.id,
                              "unscreen stars",
                              "~((~" + originalwin_copy.mainView.id + ")/(~" + imgWin.mainView.id + "))",
                              true);
                  var star_win = this.util.findWindow(id);
                  console.writeln("removeStars, rename " + id + " to " + stars_image_name);
                  this.util.windowRename(id, stars_image_name);
                  this.util.closeOneWindow(originalwin_copy);
            } else if (starnet2_linear_stars) {
                  console.writeln("removeStars get linear star image as original - starless");
                  var id = this.runPixelMathSingleMappingEx(
                              imgWin.mainView.id,
                              "linear stars",
                              originalwin_copy.mainView.id + " - " + imgWin.mainView.id,
                              true);
                  var star_win = this.util.findWindow(id);
                  // Keywords are copied from the starless image
                  star_win.keywords = this.util.filterKeywords(star_win, "AutoIntegrateStarless");
                  console.writeln("removeStars, rename " + id + " to " + stars_image_name);
                  this.util.windowRename(id, stars_image_name);
                  this.util.closeOneWindow(originalwin_copy);
            } else {
                  var star_win = this.getStarMaskWin(imgWin, stars_image_name);
            }
            if (save_array != null && !this.global.get_flowchart_data) {
                  save_array[save_array.length] = star_win.mainView.id;
            }
            console.writeln("Removed stars from " + imgWin.mainView.id + " and created stars image " + star_win.mainView.id);
            this.util.setFITSKeyword(star_win, "AutoIntegrateStars", "true", "Stars image created by AutoIntegrate");
            this.setAutoIntegrateVersionIfNeeded(star_win);
            this.setImagetypKeyword(star_win, "Master light");
            return star_win;
      } else {
            return null;
      }
}

removeStarsFromLights(fileNames)
{
      var newFileNames = [];
      var outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
      var postfix = "_starless";
      var outputExtension = ".xisf";

      var node = this.flowchart.flowchartOperation("Remove stars");
      if (this.global.get_flowchart_data) {
            return fileNames;
      }

      for (var i = 0; i < fileNames.length; i++) {
            console.writeln("Remove stars from image " + fileNames[i]);

            // Open source image window from a file
            var imageWindows = ImageWindow.open(fileNames[i]);
            if (!imageWindows || imageWindows.length == 0) {
                  this.util.throwFatalError("*** removeStarsFromLights Error: imageWindows.length: " + imageWindows.length);
            }
            var imageWindow = imageWindows[0];
            if (imageWindow == null) {
                  this.util.throwFatalError("*** removeStarsFromLights Error: Can't read file: " + fileNames[i]);
            }

            this.removeStars(
                  imageWindow,      // imgWin
                  true,             // linear_data
                  false,            // save_stars
                  null,             // save_array
                  null,             // stars_image_name
                  false,            // use_unscreen
                  true);            // from_lights
            
            var filePath = this.generateNewFileName(fileNames[i], outputDir, postfix, outputExtension);

            // Save window
            console.writeln("Save starless image as " + filePath);
            if (!this.writeImage(filePath, imageWindow)) {
                  this.util.throwFatalError("*** removeStarsFromLights Error: Can't write output image: " + imageWindow.mainView.id + ", file: " + filePath);
            }
            // Close window
            this.util.closeOneWindow(imageWindow);   

            newFileNames[newFileNames.length] = filePath;
      }
      console.writeln("removeStarsFromLights output[0] " + newFileNames[0]);
      this.engine_end_process(node);

      return newFileNames;
}

initSPCCvalues()
{
      if (this.par.use_spcc.val) {
            this.spcc_params.wavelengths = [ this.par.spcc_red_wavelength.val, this.par.spcc_green_wavelength.val, this.par.spcc_blue_wavelength.val ];
            this.spcc_params.bandhwidths = [ this.par.spcc_red_bandwidth.val, this.par.spcc_green_bandwidth.val, this.par.spcc_blue_bandwidth.val ];
            this.spcc_params.white_reference = this.par.spcc_white_reference.val;
            this.spcc_params.narrowband_mode = this.par.spcc_narrowband_mode.val;
      } else {
            this.spcc_params.wavelengths = [ ];
            this.spcc_params.bandhwidths = [ ];
            this.spcc_params.white_reference = "";
            this.spcc_params.narrowband_mode = false;
      }
}

// Return default Wavelength and BandWidth for SPCC
// We use Astrodon LRGB 2GEN filter values
getSPCCWavelengthBandWidth(filter, channel)
{
      if (filter.indexOf('H') != -1) {
            // There is H filter
            if (channel == 'R') {
                  this.H_in_R_channel = true;
            }
            return [ 656.30, 3];
      } else if (filter.indexOf('O') != -1) {
            // There is O filter
            return [ 500.70, 3];
      } else if (filter.indexOf('S') != -1) {
            // There is S filter
            return [ 671.60, 3];
      } else {
            return null;
      }
}

mapSPCCAutoNarrowband(is_RGB)
{
      if (!this.par.use_spcc.val || 
          this.par.skip_color_calibration.val ||
          !this.par.spcc_auto_narrowband.val) 
      {
            return;
      }
      if (this.process_narrowband && !is_RGB) {
            this.spcc_params.narrowband_mode = true;
            console.writeln("SPCC auto narrowband using SPCC narrowband mode");
            this.spcc_params.white_reference = "Photon Flux";
      } else {
            this.spcc_params.narrowband_mode = false;
            console.writeln("SPCC narrowband auto mode not using SPCC narrowband mode");
            this.spcc_params.white_reference = "Average Spiral Galaxy";
      }
      console.writeln("SPCC auto narrowband using " + this.spcc_params.white_reference + " white reference");

      // We allow 'Auto' mapping for SPCC and use default values
      var values = this.getSPCCWavelengthBandWidth(this.local_R_mapping, 'R');
      if (values) {
            this.spcc_params.wavelengths[0] = values[0];
            this.spcc_params.bandhwidths[0] = values[1];
            console.writeln("SPCC auto narrowband for R mapping with filter " + this.local_R_mapping + " use wavelength " + values[0] + " and bandwidth " + values[1]);
      } else {
            console.writeln("SPCC auto narrowband for R mapping with filter " + this.local_R_mapping + " use default wavelength " + this.spcc_params.wavelengths[0] + " and default bandwidth " + this.spcc_params.bandhwidths[0]);
      }
      var values = this.getSPCCWavelengthBandWidth(this.local_G_mapping, 'G');
      if (values) {
            this.spcc_params.wavelengths[1] = values[0];
            this.spcc_params.bandhwidths[1] = values[1];
            console.writeln("SPCC auto narrowband for G mapping with filter " + this.local_G_mapping + " use wavelength " + values[0] + " and bandwidth " + values[1]);
      } else {
            console.writeln("SPCC auto narrowband for G mapping with filter " + this.local_G_mapping + " use default wavelength " + this.spcc_params.wavelengths[1] + " and default bandwidth " + this.spcc_params.bandhwidths[1]);
      }
      var values = this.getSPCCWavelengthBandWidth(this.local_B_mapping, 'B');
      if (values) {
            this.spcc_params.wavelengths[2] = values[0];
            this.spcc_params.bandhwidths[2] = values[1];
            console.writeln("SPCC auto narrowband for B mapping with filter " + this.local_B_mapping + " use wavelength " + values[0] + " and bandwidth " + values[1]);
      } else {
            console.writeln("SPCC auto narrowband for B mapping with filter " + this.local_B_mapping + " use default wavelength " + this.spcc_params.wavelengths[2] + " and default bandwidth " + this.spcc_params.bandhwidths[2]);
      }
}

// basename should not have an extension
save_id_as_xisf_and_tif(id, basename)
{
      if (this.global.get_flowchart_data) {
            return;
      }

      // Find source window
      var image_win = this.util.findWindow(id);
      if (image_win == null) {
            this.util.throwFatalError("save_id_as_xisf_and_tif:could not find image " + id);
      }

      // Copy image to temporary name
      console.writeln("save_id_as_xisf_and_tif, copy image " + id);
      image_win = this.util.copyWindow(image_win, id + "_tmp");

      var filePath = this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir);
      filePath = this.util.ensurePathEndSlash(filePath) + basename;

      // Save as .xisf
      console.writeln("createStarlessChannelImages, save starless image " + filePath + ".xisf");
      if (!image_win.saveAs(filePath + ".xisf", false, false, false, false)) {
            this.util.throwFatalError("createStarlessChannelImages:failed to save image: " + filePath + ".xisf");
      }
      
      // Save as .tif
      console.writeln("createStarlessChannelImages, save starless image " + filePath + ".tif");
      if (image_win.bitsPerSample != 16) {
            console.writeln("createStarlessChannelImages:set bits to 16");
            image_win.setSampleFormat(16, false);
      }
      if (!image_win.saveAs(filePath + ".tif", false, false, false, false)) {
            this.util.throwFatalError("createStarlessChannelImages:failed to save image: " + filePath + ".tif");
      }

      this.util.closeOneWindow(image_win);
}

// Stretch channel images, remove stars and save images
// Called when this.par.save_stretched_starless_channel_images.val is true
createStarlessChannelImages(images, basenames = null)
{
      this.flowchart.flowchartParentBegin("Starless channels");

      if (basenames == null) {
            basenames = images;
      }

      for (var i = 0; i < images.length; i++) {
            this.flowchart.flowchartChildBegin(this.findChannelFromName(basenames[i]));

            var id = images[i];
            console.writeln("createStarlessChannelImages, image " + id);
            var image_win = this.util.findWindow(id);
            if (image_win == null) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("createStarlessChannelImages:could not find image " + id);
            }

            // Copy image to temporary name
            var copy_id = id + "_tmp";
            console.writeln("createStarlessChannelImages, copy image " + images[i]);
            image_win = this.util.copyWindow(image_win, copy_id);
            
            // Stretch image
            image_win = this.runHistogramTransform(image_win, false, 'channel');

            // Remove stars
            this.removeStars(image_win, false, false, null, null, false, false);

            // Rename starless image
            var new_name = this.util.ensure_win_prefix(basenames[i].replace(/_map.*/g, "_processed") + "_starless")
            console.writeln("createStarlessChannelImages, rename image " + image_win.mainView.id + " to " + new_name);
            image_win.mainView.id = new_name;

            if (this.par.stretched_channel_auto_contrast.val) {
                  this.autoContrast(image_win, 0.1, 100);
            }

            // Save image in .xisf and .tif format
            this.save_id_as_xisf_and_tif(image_win.mainView.id, image_win.mainView.id);

            this.global.processed_channel_images[this.global.processed_channel_images.length] = image_win.mainView.id;

            if (copy_id != image_win.mainView.id) {
                  this.util.closeOneWindowById(copy_id);
            }

            this.flowchart.flowchartChildEnd(this.findChannelFromName(basenames[i]));
      }
      this.flowchart.flowchartParentEnd("Starless channels");
}

createStarsImageFromFinalImage(id)
{
      var starless_name = id + "_stars";
      var image_win = this.util.findWindow(starless_name);
      if (image_win != null) {
            // We already have starless image
            console.writeln("createStarsImageFromFinalImage, already stars image " + id);
            return;
      }

      console.writeln("createStarsImageFromFinalImage, image " + id);

      // Create temporary copy of image
      var image_win = this.util.findWindow(id);
      image_win = this.util.copyWindow(image_win, id + "_tmp");

      // Create starless image
      var stars_win = this.removeStars(image_win, false, true, null, null, true, false);

      if (stars_win != null) {
            stars_win.mainView.id = starless_name;

            // Mark as a final image, it is created from the final image
            this.setFinalImageKeyword(stars_win);

            // Save stars image in .xisf and .tif format
            this.save_id_as_xisf_and_tif(stars_win.mainView.id, starless_name);

            // Add to channel images as this is often used with channel images
            this.global.processed_channel_images[this.global.processed_channel_images.length] = starless_name;
      } else {
            if (!this.global.get_flowchart_data) {
                  this.util.throwFatalError("createStarsImageFromFinalImage:failed to create stars image " + id);
            }
      }

      if (!this.global.get_flowchart_data) {
            this.guiUpdatePreviewWin(this.util.findWindow(id)); // Undo preview update from this.removeStars
      }

      this.util.closeOneWindow(image_win);
}

// Extract channels to separate images and save stretched starless images
// Called when this.par.save_stretched_starless_channel_images.val is true
extractChannelsAndSaveStarlessImages(RGB_win_id)
{
      let channels = [ "R", "G", "B" ];
      let images = [];
      this.flowchart.flowchartParentBegin("Extract channels");
      for (var i = 0; i < channels.length; i++) {
            this.flowchart.flowchartChildBegin(channels[i]);
            let id = this.extractRGBchannel(RGB_win_id, channels[i], false);
            images[images.length] = id;
            this.flowchart.flowchartChildEnd(channels[i]);
      }
      this.flowchart.flowchartParentEnd("Extract channels");

      this.createStarlessChannelImages(images, [ 'Integration_R_processed', 'Integration_G_processed', 'Integration_B_processed' ]);
      
      for (var i = 0; i < images.length; i++) {
            this.util.closeOneWindowById(images[i]);
      }
}

/* Do custom mapping of channels to RGB image. We do some of the same 
 * stuff here as in combineRGBimage.
 * We process one of the this.global.narrowBandPalettes here to
 * create narrowband mapping.
 * If filtered_lights != null we do not do any processing, just check
 * that all files exist.
 */
customMapping(RGBmapping, filtered_lights)
{
      if (filtered_lights != null) {
            this.util.addProcessingStep("Check custom mapping");
            this.is_rgb_files = filtered_lights.rgb;
            this.is_narrowband_files = filtered_lights.narrowband;
            var check_allfilesarr = filtered_lights.allfilesarr;
      } else {
            this.util.addProcessingStepAndStatusInfo("Custom mapping");
            var check_allfilesarr = null;
      }

      if (this.local_narrowband_mapping == 'Auto') {
            // Do auto mapping, we may get here without mapping
            // when using extract channels option.
            this.findAutoMappingForIntegratedImages(this.global.start_images.L_R_G_B);
      }

      /* Get updated mapping strings and collect images
       * used in mapping.
       */
      var mapping_L_images = [];
      var mapping_R_images = [];
      var mapping_G_images = [];
      var mapping_B_images = [];

      /* Get a modified mapping with tags replaced with real image names.
       */
      if (!this.process_narrowband && this.is_luminance_images) {
            var luminance_mapping = this.mapCustomAndReplaceImageNames('L', mapping_L_images, check_allfilesarr);
      }
      var red_mapping = this.mapCustomAndReplaceImageNames('R', mapping_R_images, check_allfilesarr);
      var green_mapping = this.mapCustomAndReplaceImageNames('G', mapping_G_images, check_allfilesarr);
      var blue_mapping = this.mapCustomAndReplaceImageNames('B', mapping_B_images, check_allfilesarr);

      if (check_allfilesarr != null) {
            /* Just checking that all files exist. */
            return null;
      }

      RGBmapping.channels_from_mappings = this.findChannelsFromMappings([this.local_R_mapping, this.local_G_mapping, this.local_B_mapping]);

      if (this.process_narrowband) {
            /* For narrowband we have two options:
             *
             * 1. Do PixelMath mapping in linear format.
             *    https://jonrista.com/the-astrophotographers-guide/PixInsights/narrow-band-combinations-with-pixelmath-hoo/
             * 2. We do auto-stretch of images before PixelMath. Stretch is done to make
             *    images roughly match with each other. In this case we have already stretched image.
             *    https://www.lightvortexastronomy.com/tutorial-narrowband-bicolour-palette-combinations.html
             *    https://www.lightvortexastronomy.com/tutorial-narrowband-hubble-palette.html
             * 
             * User can choose in the GUI interface which one to use.
             */

            if (this.luminance_id == null) {
                  // Check for luminance image.
                  // We may already have copied this.L_id so we do it
                  // here only if it is not copied yet.
                  this.luminance_id = this.copyToMapIf(this.L_id);
                  this.cropImageIf(this.luminance_id);
            }

            /* Make a copy so we do not change the original integrated images.
             * Here we create image with _map added to the end 
             * (Integration_H -> Integration_H_map).
             */
            var images = [];

            this.arrayAppendCheckDuplicates(images, mapping_R_images);
            this.arrayAppendCheckDuplicates(images, mapping_G_images);
            this.arrayAppendCheckDuplicates(images, mapping_B_images);

            if (this.par.debug.val) console.writeln('customMapping: copyToMapImages(images)');
            this.copyToMapImages(images);

            if (this.par.debug.val) console.writeln('customMapping: flowchartParentBegin("Channels")');
            this.flowchart.flowchartParentBegin("Channels");
            if (this.luminance_id != null 
                && images.indexOf(this.luminance_id) == -1
                && (this.par.GC_before_channel_combination.val || this.par.remove_stars_channel.val))
            {
                  // Luminance image is not used in mapping so it is not processed in the loop below
                  this.flowchart.flowchartChildBegin("L");
                  this.processChannelImage(this.luminance_id, true);
                  this.flowchart.flowchartChildEnd("L");
            }
            for (var i = 0; i < images.length; i++) {
                  if (this.par.debug.val) console.writeln('customMapping: flowchartChildBegin(findChannelFromName(images[i]))');
                  this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));

                  this.cropImageIf(images[i]);
                  this.processChannelImage(images[i], images[i] == this.luminance_id);
                  
                  if (this.par.debug.val) console.writeln('customMapping: flowchartChildEnd(findChannelFromName(images[i]))');
                  this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
            }
            if (this.par.debug.val) console.writeln('customMapping: flowchartParentEnd("Channels")');
            this.flowchart.flowchartParentEnd("Channels");

            if (images.length > 0 && !this.global.get_flowchart_data) {
                  // Sky analysis must select the stretching method before linear fit
                  // checks it below. Use H channel image if available as it usually
                  // has the best signal, otherwise the first linear channel image.
                  var sky_analysis_image = images[0];
                  for (var sky_i = 0; sky_i < images.length; sky_i++) {
                        if (this.findChannelFromName(images[sky_i]) == 'H') {
                              sky_analysis_image = images[sky_i];
                              break;
                        }
                  }
                  this.skyAnalysisStretching(this.util.findWindow(sky_analysis_image), this.local_image_stretching);
            }

            var narrowband_linear_fit = this.par.narrowband_linear_fit.val;
            if (narrowband_linear_fit == "Auto" && this.par.narrowband_normalization.val) {
                  console.writeln("Narrowband linear fit is Auto and narrowband normalization is used, do not use linear fit.");
                  narrowband_linear_fit = "None";
            }
            if (narrowband_linear_fit == "Auto") {
                  /* By default we do not do linear fit
                   * if we stretch with Auto STF or Histogram stretch. 
                   * If we stretch with MaskedStretch we use linear
                   * fit to balance channels better.
                   */
                  if (this.local_image_stretching == 'Auto STF'
                        || this.local_image_stretching == 'Histogram stretch')
                  {
                        console.writeln("Narrowband linear fit is Auto and stretching is " + this.local_image_stretching + ", do not use linear fit.");
                        narrowband_linear_fit = "None";
                        var planned = this.sky_analysis_planned_stretching;
                        if (!this.global.get_flowchart_data && planned != null && planned != 'Auto STF' && planned != 'Histogram stretch') {
                              // Sky analysis changed the stretching method so the flowchart generated
                              // before processing has linear fit, remove it
                              this.flowchart.flowchartRemoveOperations("LinearFit", true);
                        }
                  } else {
                        console.writeln("Narrowband linear fit is Auto and stretching is " + this.local_image_stretching + ", use linear fit.");
                        var planned = this.sky_analysis_planned_stretching;
                        if (!this.global.get_flowchart_data && (planned == 'Auto STF' || planned == 'Histogram stretch')) {
                              // Sky analysis changed the stretching method so the flowchart generated
                              // before processing does not have linear fit
                              this.flowchart.flowchartAutoAddedOperation("LinearFit");
                        }
                  }
            }

            // Narrowband mapping name is stored into this.local_narrowband_mapping
            // Some predefined mapping work best with linear data, some with stretched data.
            // For example Dynamic Foraxx palettes should be used with stretched data
            // so we check if we should use stretched data for mapping.

            if (this.useStretchedNarrowBandData(this.local_narrowband_mapping)) {
                  console.writeln("Narrowband mapping using stretched data with palette " + this.local_narrowband_mapping);
                  var mapping_on_nonlinear_data = true;
            } else {
                  var mapping_on_nonlinear_data = this.par.mapping_on_nonlinear_data.val;
            }

            if (narrowband_linear_fit != "None") {
                  /* Do a linear fit of images before PixelMath and before possible
                  * stretching. We do this on both cases, linear and stretched.
                  */
                  var refimage = this.findLinearFitHSOMapRefimage(images, narrowband_linear_fit);
                  this.util.addProcessingStep("Linear fit using " + refimage);
                  this.linearFitArray(refimage, images, true);
                  this.copyLinearFitReferenceImage(refimage);
            }
            if (this.par.narrowband_normalization.val && !mapping_on_nonlinear_data) {
                  this.narrowbandNormalization(images, true);
            }
            if (this.checkNoiseReduction('RGB', 'channel')) {
                  // Do noise reduction after linear fit.
                  this.flowchart.flowchartParentBegin("Channels");
                  for (var i = 0; i < images.length; i++) {
                        this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
                        this.channelNoiseReduction(images[i]);
                        this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
                  }
                  this.flowchart.flowchartParentEnd("Channels");
                  RGBmapping.channel_noise_reduction = true;
            }

            var bxt_run = false;
            if (!mapping_on_nonlinear_data) {
                  /* We run PixelMath using linear images. 
                   */
                  this.util.addProcessingStep("Custom mapping, linear narrowband images");
            } else {
                  /* Stretch images to non-linear before combining with PixelMath.
                   */
                  this.util.addProcessingStep("Custom mapping, stretched narrowband images");
                  if (this.par.remove_stars_before_stretch.val) {
                        this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
                        this.util.throwFatalError("Narrowband mapping using non-linear data is not compatible with Remove stars before stretch option.");
                  }
                  this.flowchart.flowchartParentBegin("Stretch channels");
                  for (var i = 0; i < images.length; i++) {
                        this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
                        if (!this.par.skip_sharpening.val) {
                               if (this.par.use_blurxterminator.val) {
                                    /* Run BlurXTerminator separately for each channel since
                                     * we want to run it on linear data.
                                     */
                                    this.runBlurXTerminator(ImageWindow.windowById(images[i]), false);
                                    bxt_run = true;
                              }
                        }
                        this.runHistogramTransform(this.util.findWindow(images[i]), false, this.findChannelFromName(images[i]));
                        if (images[i] == this.luminance_id) {
                              // Luminance image is used in mapping so it is now stretched. Otherwise
                              // luminance image is still linear and it is stretched in processLimage.
                              RGBmapping.luminance_stretched = true;
                        }
                        this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
                  }
                  this.flowchart.flowchartParentEnd("Stretch channels");
                  RGBmapping.stretched = true;
                  if (this.par.narrowband_normalization.val) {
                        this.narrowbandNormalization(images, false);
                  }
            }

            if (this.par.bxt_correct_channels.val && !bxt_run && this.par.use_blurxterminator.val) {
                  // Run BlurXTerminator on all channels if we did not run it earlier
                  this.flowchart.flowchartParentBegin("Channels");
                  for (var i = 0; i < images.length; i++) {
                        this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
                        this.runBlurXTerminator(ImageWindow.windowById(images[i]), true);
                        this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
                  }
                  this.flowchart.flowchartParentEnd("Channels");
            }
            if (this.par.save_processed_channel_images.val) {
                  // Save processed channel images before we combine them
                  for (var i = 0; i < images.length; i++) {
                        this.saveProcessedImage(images[i], images[i]);
                  }
            }
            if (this.par.save_stretched_starless_channel_images.val) {
                  this.createStarlessChannelImages(images);
            }
      
            /* Run PixelMath to create a combined RGB image.
             */
            this.RGB_win_id = this.runPixelMathRGBMappingFindRef(
                              this.ppar.win_prefix + "Integration_RGB_combined", 
                              red_mapping.mapping, 
                              green_mapping.mapping, 
                              blue_mapping.mapping,
                              RGBmapping.channels_from_mappings);

            RGBmapping.combined = true;

            this.RGB_win = this.util.findWindow(this.RGB_win_id);
            this.guiUpdatePreviewWin(this.RGB_win);

            this.util.setFITSKeywordNoOverwrite(this.RGB_win, "AutoIntegrateNarrowband", "true", "If true then this is a narrowband image");
            this.util.setFITSKeyword(
                  this.RGB_win, 
                  "AutoIntegrateFilters", 
                  red_mapping.filters + ',' + green_mapping.filters + ',' + blue_mapping.filters, 
                  "Filters used");

            if (this.par.remove_stars_stretched.val && RGBmapping.stretched) {
                  let win = this.removeStars(this.RGB_win, false, !this.local_RGB_stars, null, null, this.par.unscreen_stars.val);
                  if (win != null && !this.local_RGB_stars) {
                        this.RGB_stars_win_HT = win;
                  }
                  if (!this.is_luminance_images) {
                        // use starless RGB image as mask
                        this.colorEnsureMask(this.RGB_win_id, true, true);
                  }
            }

            this.RGB_win.show();
            this.util.addScriptWindow(this.RGB_win_id);

      } else {
            // We have both RGB and narrowband, do custom mapping on individual channels.
            // Here we just create different combined channels in linear format and
            // then continue as normal RGB processing.
            // If we have multiple images in mapping we use linear fit to match
            // them before PixelMath.
            this.flowchart.flowchartParentBegin("RGB+Narrowband");
            this.util.addProcessingStep("RGB and narrowband mapping, create LRGB channel images and continue with RGB workflow");
            if (this.local_L_mapping == 'Auto' && this.L_id == null) {
                  // Auto mapping with no L image, skip mapping
                  this.local_L_mapping = '';
            }
            if (this.local_L_mapping != '') {
                  this.luminance_id = this.mapRGBchannel(mapping_L_images, this.ppar.win_prefix + "Integration_L", luminance_mapping.mapping, true, 'L');
                  this.guiUpdatePreviewId(this.luminance_id);
                  this.is_luminance_images = true;
            }

            this.red_id = this.mapRGBchannel(mapping_R_images, this.ppar.win_prefix + "Integration_R", red_mapping.mapping, false, 'R');
            this.green_id = this.mapRGBchannel(mapping_G_images, this.ppar.win_prefix + "Integration_G", green_mapping.mapping, false, 'G');
            this.blue_id = this.mapRGBchannel(mapping_B_images, this.ppar.win_prefix + "Integration_B", blue_mapping.mapping, false, 'B');

            this.flowchart.flowchartParentEnd("RGB+Narrowband");
      }

      return RGBmapping;
}

isCustomMapping(narrowband)
{
      return narrowband && !this.par.use_RGBNB_Mapping.val && !this.par.use_RGBHa_Mapping.val;
}

/* Copy id to _map name if id not null. This is done to avoid
 * modifying the original image.
 */
copyToMapIf(id)
{
      if (id != null) {
            if (id.endsWith("_map")) {
                  new_id = id;
            } else {
                  var new_id = this.util.remove_autocontinue_prefix(id);
                  new_id = this.util.ensure_win_prefix(new_id + "_map");
                  if (this.util.findWindow(new_id) == null) {
                        this.util.copyWindow(this.util.findWindow(id), new_id);
                  }
            }
            this.global.temporary_windows[this.global.temporary_windows.length] = new_id;
            return new_id;
      } else {
            return id;
      }
}

/* Copy integration_RGB to Integration_RGB_map so we do not
 * modify the original image.
 * Global variable this.RGB_win_id is set to the new image id and
 * this.RGB_win is set to the new image window.
 */ 
mapColorImage(oldname, newname)
{
      if (newname == this.RGB_win_id) {
            console.writeln("mapColorImage using existing image " + oldname);
            return;
      }
      console.writeln("mapColorImage " + oldname + " to " + newname);
      this.RGB_win_id = this.util.ensure_win_prefix(newname);
      this.util.copyWindow(this.util.findWindow(this.RGB_color_id), this.RGB_win_id);
      this.RGB_win = ImageWindow.windowById(this.RGB_win_id);
      this.RGB_win.show();
}

RGBcopyToMapIf(ch, id)
{
      this.flowchart.flowchartChildBegin(ch);

      var mapped_id = this.copyToMapIf(id);
      this.cropImageIf(mapped_id);
      this.processChannelImage(mapped_id, false);

      this.flowchart.flowchartChildEnd(ch);

      return mapped_id;
}

// Check if we have any of LRGB channels listed in
// narrowband mappings
hasLRGBchannelsInNarrowbandMapping()
{
      if (this.local_R_mapping == 'Auto' || this.local_G_mapping == 'Auto' || this.local_B_mapping == 'Auto') {
            // We allow 'Auto' mapping and assume RGB
            console.writeln("hasLRGBchannelsInNarrowbandMapping: found Auto mapping, assume RGB");
            return true;
      }
      // Find one of RGB chars from mappings
      for (var ch of ['L', 'R', 'G', 'B']) {
            if (this.local_R_mapping.indexOf(ch) != -1
                || this.local_G_mapping.indexOf(ch) != -1
                ||  this.local_B_mapping.indexOf(ch) != -1) 
            {
                  console.writeln("hasLRGBchannelsInNarrowbandMapping: found " + ch + " in narrowband mapping, R: " + this.local_R_mapping +
                                 ", G: " + this.local_G_mapping + ", B: " + this.local_B_mapping);
                  return true;
            }
      }
      console.writeln("hasLRGBchannelsInNarrowbandMapping: not found " + ch + " in narrowband mapping, R: " + this.local_R_mapping +
                      ", G: " + this.local_G_mapping + ", B: " + this.local_B_mapping);
      return false;
}

/* Map RGB channels. We do PixelMath mapping here if we have narrowband images.
 */
mapLRGBchannels(RGBmapping)
{
      this.is_rgb_files = this.R_id != null || this.G_id != null || this.B_id != null;
      this.is_narrowband_files = this.H_id != null || this.S_id != null || this.O_id != null;
      var rgb = this.is_rgb_files;
      this.process_narrowband = this.is_narrowband_files || 
                           this.par.force_narrowband_mapping.val;
      var custom_mapping = this.isCustomMapping(this.process_narrowband);

      if (this.H_id != null) {
            console.writeln("mapLRGBchannels, H_id " + this.H_id);
      } else if (this.R_id != null) {
            console.writeln("mapLRGBchannels, R_id " + this.R_id);
      } else if (this.L_id != null) {
            console.writeln("mapLRGBchannels, L_id " + this.L_id);
      }

      if (rgb 
          && this.process_narrowband 
          && !this.par.force_narrowband_mapping.val
          && this.hasLRGBchannelsInNarrowbandMapping()) 
      {
            this.util.addProcessingStep("There are both RGB and narrowband data in mappings, processing as RGB image");
            this.process_narrowband = false;
      }
      if (this.process_narrowband) {
            this.util.addProcessingStep("Processing as narrowband image");
      }

      this.util.addProcessingStepAndStatusInfo("Map LRGB channels");

      if (custom_mapping) {
            this.util.addProcessingStep("Narrowband files, use custom mapping");
            RGBmapping = this.customMapping(RGBmapping, null);

      } else {
            this.util.addProcessingStep("Normal RGB processing");
            console.writeln("Make a copies of original windows.");
            
            this.flowchart.flowchartParentBegin("Channels");

            this.flowchart.flowchartChildBegin("L");
            if (this.luminance_id == null) {
                  // We may already have copied this.L_id so we do it
                  // here only if it is not copied yet.
                  this.luminance_id = this.copyToMapIf(this.L_id);
                  this.cropImageIf(this.luminance_id);
            }
            this.processChannelImage(this.luminance_id, true, 'L');
            this.flowchart.flowchartChildEnd("L");

            this.red_id = this.RGBcopyToMapIf("R", this.R_id);
            this.green_id = this.RGBcopyToMapIf("G", this.G_id);
            this.blue_id = this.RGBcopyToMapIf("B", this.B_id);

            this.flowchart.flowchartParentEnd("Channels");
      }
      return RGBmapping;
}

// add as a first item, first item should be the best image
insert_image_for_integrate(images, new_image, ssweight)
{
      console.writeln("insert_image_for_integrate " + new_image + ", ssweight=" + ssweight);
      images.unshift(new Array(2));
      images[0][0] = true;                // enabled
      images[0][1] = new_image;           // path
}

// add to the end
append_image_for_integrate(images, new_image, ssweight)
{
      console.writeln("append_image_for_integrate " + new_image + ", ssweight=" + ssweight);
      var len = images.length;
      images[len] = [];
      images[len][0] = true;
      images[len][1] = new_image;
}

/* After ImageAnalysis run StarAlignment on *.xisf files.
   The output will be *_r.xisf files.
   old: After ImageAnalysis run StarAlignment on *_a.xisf files.
   old: The output will be *_a_r.xisf files.
*/
runStarAlignment(imagetable, refImage)
{
      this.util.addProcessingStepAndStatusInfo("Star alignment reference image " + refImage);
      console.writeln("runStarAlignment input[0] " + imagetable[0]);
      var node = this.flowchart.flowchartOperation("StarAlignment");

      if (this.global.get_flowchart_data) {
            return imagetable;
      }

      var targets = [];

      for (var i = 0; i < imagetable.length; i++) {
            targets[targets.length] = [ true, true, imagetable[i] ];    // enabled, isFile, image
      }

      var P = new StarAlignment;
      P.sensitivity = this.par.staralignment_sensitivity.val;                                  // default 0.50
      P.maxStarDistortion = this.par.staralignment_maxstarsdistortion.val;                     // default 0.6
      P.structureLayers = this.par.staralignment_structurelayers.val;                          // default 5
      P.noiseReductionFilterRadius = this.par.staralignment_noisereductionfilterradius.val;    // default 0
      if (this.par.use_drizzle.val) {
            P.generateDrizzleData = true; /* Generate .xdrz files. */
      } else {
            P.generateDrizzleData = false;
      }
      P.outputDirectory = this.global.outputRootDir + this.global.AutoOutputDir;
      P.referenceImage = refImage;
      P.referenceIsFile = true;
      P.targets = targets;
      P.overwriteExistingFiles = true;
      // P.onError = StarAlignment.Continue;
      /*
       * Read-only properties
       *
       P.outputData = [ // outputImage, outputMask, totalPairMatches, inliers, overlapping, regularity, quality, rmsError, rmsErrorDev, peakErrorX, peakErrorY, H11, H12, H13, H21, H22, H23, H31, H32, H33, frameAdaptationBiasRK, frameAdaptationBiasG, frameAdaptationBiasB, frameAdaptationSlopeRK, frameAdaptationSlopeG, frameAdaptationSlopeB, frameAdaptationAvgDevRK, frameAdaptationAvgDevG, frameAdaptationAvgDevB, referenceStarX, referenceStarY, targetStarX, targetStarY, outputDistortionMap
       ];
       */
      P.executeGlobal();
      this.printAndSaveProcessValues(P);

      this.engine_end_process(node);

      var alignedFiles = this.fileNamesFromOutputData(P.outputData);

      this.util.addProcessingStep("runStarAlignment, " + alignedFiles.length + " files");
      console.writeln("output[0] " + alignedFiles[0]);

      this.global.star_alignment_image = refImage;

      return alignedFiles;
}

runCometAlignment(filenames, filename_postfix)
{
      console.writeln("Comet alignment, get metadata for images.");
      var node = this.flowchart.flowchartOperation("CometAlignment");

      if (this.global.get_flowchart_data) {
            return filenames;
      }

      var filter_files = this.getFilterFiles(filenames, this.global.pages.LIGHTS, '');

      /* Collect all file infos into a single list. 
       */
      console.writeln("Comet alignment, sort images by date.");
      var file_info_list = [];
      for (var i = 0; i < filter_files.allfilesarr.length; i++) {
            file_info_list = file_info_list.concat(filter_files.allfilesarr[i].files);
      }

      /* Sort the list by date. 
       */
      file_info_list.sort((a, b) => {
            if (a.date_obs < b.date_obs) {
                  return -1;
            } else if (a.date_obs > b.date_obs) {
                  return 1;
            } else {
                  this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
                  this.util.throwFatalError("Comet alignment failed, equal DATE-OBS " + a.date_obs + " in files " + a.name + " and " + b.name);
                  return 0;
            }
      });

      /* Generate targetFrames.
       */
      console.writeln("Comet alignment, generate target frame info.");
      var splt = this.par.comet_first_xy.val.split(",");
      if (splt.length != 2) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("Comet alignment failed, incorrect first image X,Y format " + this.par.comet_first_xy.val);
      }
      var first_x = parseInt(splt[0]);
      var first_y = parseInt(splt[1]);
      var splt = this.par.comet_last_xy.val.split(",");
      if (splt.length != 2) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("Comet alignment failed, incorrect last image X,Y format " + this.par.comet_last_xy.val);
      }
      var last_x = parseInt(splt[0]);
      var last_y = parseInt(splt[1]);
      var first_jd = Math.calendarTimeToJD(file_info_list[0].date_obs);
      var last_jd = Math.calendarTimeToJD(file_info_list[file_info_list.length - 1].date_obs);

      var diff_x = last_x - first_x;
      var diff_y = last_y - first_y;
      var diff_jd = last_jd - first_jd;

      var speed_x = diff_x / diff_jd;
      var speed_y = diff_y / diff_jd;

      // Number Math.calendarTimeToJD( String dateTime )

      // Target frames example
      // [ path, enabled, date, jd, x, y, fixed, drizzlePath
      //      ["D:/Telescopes/TelescopeLive/COMETC2022E3_LRGB_SPA-1-CMOS/SPA-1-CMOS_2023-01-31T04-47-07_COMETC2022E3_Luminance_30s_ID333839_cal.fits", true, "", 2459975.699387777596712, 6950.60, 1804.66, true, ""],
      //      ["D:/Telescopes/TelescopeLive/COMETC2022E3_LRGB_SPA-1-CMOS/SPA-1-CMOS_2023-01-31T04-47-40_COMETC2022E3_Luminance_30s_ID333840_cal.fits", true, "", 2459975.699768784921616, 6901.26, 1817.37, false, ""],
      //      ["D:/Telescopes/TelescopeLive/COMETC2022E3_LRGB_SPA-1-CMOS/SPA-1-CMOS_2023-01-31T05-30-01_COMETC2022E3_Blue_30s_ID333926_cal.fits", true, "", 2459975.729182534851134, 3091.91, 2798.20, false, ""],
      //      ["D:/Telescopes/TelescopeLive/COMETC2022E3_LRGB_SPA-1-CMOS/SPA-1-CMOS_2023-01-31T05-30-34_COMETC2022E3_Blue_30s_ID333927_cal.fits", true, "", 2459975.729565069545060, 3042.37, 2810.96, true, ""]
      // ];
      var targetFrames = [];
      for (var i = 0; i < file_info_list.length; i++) {
            let x;
            let y;
            let jd = Math.calendarTimeToJD(file_info_list[i].date_obs);
            if (i == 0) {
                  x = first_x;
                  y = first_y;
            } else {
                  x = targetFrames[i-1][4] + (jd - targetFrames[i-1][3]) * speed_x;
                  y = targetFrames[i-1][5] + (jd - targetFrames[i-1][3]) * speed_y;
            }
            // path, enabled, date, jd, x, y, fixed, drizzlePath
            targetFrames[targetFrames.length] = [
                  file_info_list[i].name,                                                       // 0 path
                  true,                                                                         // 1 enabled
                  "",                                                                           // 2 date
                  jd,                                                                           // 3 jd
                  x,                                                                            // 4 x
                  y,                                                                            // 5 y
                  false,                                                                        // 6 fixed
                  this.par.use_drizzle.val ? File.changeExtension(file_info_list[i].name, ".xdrz") : ""   // 7 drizzlePath
            ];
      }
      targetFrames[0][6] = true;
      targetFrames[targetFrames.length-1][4] = last_x;
      targetFrames[targetFrames.length-1][5] = last_y;
      targetFrames[targetFrames.length-1][6] = true;

      console.writeln("[ path, enabled, date, jd, x, y, fixed, drizzlePath, diff x, diff y]");
      for (var i = 0; i < targetFrames.length; i++) {
            console.write('[');
            for (var j = 0; j < targetFrames[i].length; j++) {
                  console.write(targetFrames[i][j] + ", ");
            }
            if (i == 0) {
                  console.writeln("0, 0");
            } else {
                  console.writeln((targetFrames[i][4] - targetFrames[i-1][4]) + ", " +
                                  (targetFrames[i][5] - targetFrames[i-1][5]));
            }
      }

      console.writeln("Comet alignment, call CometAlignment.");

      var P = new CometAlignment;
      P.targetFrames = targetFrames;
      P.referenceIndex = 0;
      P.fitPSF = true;
      P.operandImageFilePath = "";
      P.operandSubtractAligned = true;
      P.operandLinearFit = true;
      P.operandLinearFitLow = 0.000000;
      P.operandLinearFitHigh = 0.920000;
      P.operandNormalize = true;
      P.drizzleWriteStarAlignedImage = true;
      P.drizzleWriteCometAlignedImage = true;
      P.pixelInterpolation = CometAlignment.Lanczos4;
      P.linearClampingThreshold = 0.30;
      P.inputHints = "";
      P.outputHints = "";
      P.outputDirectory = this.global.outputRootDir + this.global.AutoOutputDir;
      P.outputExtension = ".xisf";
      P.outputPrefix = "";
      P.outputPostfix = "_ca";
      P.overwriteExistingFiles = true;
      P.generateCometPathMap = true;
      P.onError = CometAlignment.OnError_Continue;
      P.useFileThreads = true;
      P.fileThreadOverload = 1.00;
      P.maxFileReadThreads = 0;
      P.maxFileWriteThreads = 0;

      P.executeGlobal();

      this.printAndSaveProcessValues(P);
      this.engine_end_process(node);

      this.alignedFiles = [];
      for (var i = 0; i < filenames.length; i++) {
            this.alignedFiles[this.alignedFiles.length] = filenames[i].replace(filename_postfix + ".", filename_postfix + "_ca.");
      }

      this.util.addProcessingStep("Comet alignment, " + this.alignedFiles.length + " files");
      console.writeln("output[0] " + this.alignedFiles[0]);

      return this.alignedFiles;
}

getWindowSizeFromFilename(filename)
{
      var imageWindows = ImageWindow.open(filename);
      if (imageWindows == null || imageWindows.length == 0) {
            return [0, 0];
      }
      var imageWindow = imageWindows[0];
      if (imageWindow == null) {
            return [0, 0];
      }
      
      var ret = [ imageWindow.mainView.image.width, imageWindow.mainView.image.height ];

      imageWindow.forceClose();

      return ret;
}

getLocalNormalizationScale(filename, defscale)
{
      var wh = this.getWindowSizeFromFilename(filename);
      var mindim = Math.min(wh[0], wh[1]);
      if (mindim >= 4 * defscale) {
            // keep default
            return 0;
      }
      // decrease scale
      var scale = defscale;
      while (mindim < 4 * scale) {
            scale = scale / 2;
      }
      console.writeln("getLocalNormalizationScale:filename " + filename + ", scale " + scale + ", defscale " + defscale + ", mindim " + mindim);
      return scale;
}

runLocalNormalization(imagetable, refImage, filter, ssweights)
{
      if (imagetable.length == 0) {
            // No new files are needed
            this.util.addWarningStatus("No files for local normalization for filter " + filter);
            return false;
      }

      this.util.addProcessingStepAndStatusInfo("Local normalization, filter " + filter + ", reference image " + refImage);
      var node = this.flowchart.flowchartOperation("LocalNormalization", !this.par.local_normalization.val);

      if (this.global.get_flowchart_data) {
            console.writeln("runLocalNormalization, flowchart run");
            return true;
      }

      if (this.par.use_processed_files.val) {
            var fileNames = [];
            for (var i = 0; i < imagetable.length; i++) {
                  fileNames[i] = imagetable[i][1];
            }
            var fileProcessedStatus = this.getFileProcessedStatusEx(fileNames, "", this.global.outputRootDir + this.global.AutoOutputDir, ".xnml");
            if (fileProcessedStatus.processed.length == fileNames.length) {
                  this.util.addProcessingStep("Using existing local normalization files");
                  return true;
            }
      }

      var targets = [];
      var unique_files = [];

      for (var i = 0; i < imagetable.length; i++) {
            console.writeln("runLocalNormalization, check for duplicates imagetable["+i+"][1]=" + imagetable[i][1]);
            // we may have duplicates, filter them out
            if (unique_files.indexOf(imagetable[i][1]) != -1) {
                  console.writeln("runLocalNormalization, remove duplicate " + imagetable[i][1]);
                  continue;
            }
            unique_files[unique_files.length] = imagetable[i][1];
            if (this.par.start_from_imageintegration.val) {
                  // If we are starting from image integration then we
                  // use existing .xnml files.
                  var xnml_file = this.getLocalNormalizationFile(imagetable[i][1]);
                  if (File.exists(xnml_file)) {
                        console.writeln("runLocalNormalization, use existing " + xnml_file);
                        continue;
                  }
            }
            targets[targets.length] = [ true, imagetable[i][1] ];
            console.writeln("runLocalNormalization, add targets["+targets.length+"][1]=" + targets[targets.length-1][1]);
      }
      if (unique_files.length == 1) {
            if (this.isMasterImageFile(unique_files[0])) {
                  this.util.addProcessingStep("Local normalization not needed, filter " + filter + " has an integrated master image");
            } else {
                  this.util.addWarningStatus("Local normalization skipped, only one file for filter " + filter);
            }
            return false;
      }
      if (targets.length == 0) {
            // All files have existing .xnml files
            this.util.addProcessingStep("Using existing local normalization files");
            return true;
      }

      if (this.par.localnormalization_integrated_reference.val) {
            refImage = this.createLocalNormalizationReference(unique_files, refImage, filter, ssweights);
      }

      var P = this.newLocalNormalization(refImage, targets, this.global.outputRootDir + this.global.AutoOutputDir);

      P.executeGlobal();

      this.printAndSaveProcessValues(P);
      this.engine_end_process(node);
      return true;
}

// targets is [ enabled, image ]
newLocalNormalization(refImage, targets, outputDirectory)
{
      var P = new LocalNormalization;
      if (this.par.use_localnormalization_multiscale.val) {
            console.writeln("newLocalNormalization, use multiscale analysis");
            P.scaleEvaluationMethod = LocalNormalization.ScaleEvaluationMethod_MultiscaleAnalysis;
      } else {
            // use default: P.scaleEvaluationMethod = LocalNormalization.ScaleEvaluationMethod_PSFSignal;
      }
      var scale = this.getLocalNormalizationScale(refImage, P.scale);
      if (scale != 0) {
            P.scale = scale;
      }
      P.referencePathOrViewId = refImage;
      if (this.global.pixinsight_version_num >= 1080900) {
            P.referenceIsView = false;
      }
      P.targetItems = targets;            // [ enabled, image ]
      P.outputDirectory = outputDirectory;
      P.overwriteExistingFiles = true;
      return P;
}

// Select files that are integrated for a local normalization reference image. Like in
// WBPP the best third of the files is used, at least 3 and at most 20 files. The best
// or user selected image is always the first one.
selectLocalNormalizationReferenceFiles(files, best_image, ssweights)
{
      var weight = (name) => (ssweights && ssweights[name] > 0 ? ssweights[name] : 0);
      var count = Math.max(3, Math.min(20, Math.floor(files.length / 3)));
      var others = files.filter((name) => name != best_image);
      others.sort((a, b) => weight(b) - weight(a));
      return [ best_image ].concat(others).slice(0, count);
}

// Create a reference image for local normalization by integrating the best images. Done in the
// same way as in WBPP: the best images are normalized to the best image and integrated.
// It has the average gradient of the images, which can be bigger than in the best image.
// Returns the file name of the reference image, or best_image if integration is not possible.
createLocalNormalizationReference(files, best_image, filter, ssweights)
{
      if (files.length < 3 || files.indexOf(best_image) < 0) {
            this.util.addProcessingStep("Local normalization reference for filter " + filter + " is a single image " + best_image);
            return best_image;
      }
      var ref_files = this.selectLocalNormalizationReferenceFiles(files, best_image, ssweights);
      console.noteln("Create local normalization reference for filter " + filter + " from " + ref_files.length + " images");
      for (var i = 0; i < ref_files.length; i++) {
            console.writeln("  " + ref_files[i] + ", ssweight=" + (ssweights ? ssweights[ref_files[i]] : null));
      }

      // Normalization files have the same names as the final ones so they need a separate directory
      var ref_dir = this.util.ensurePathEndSlash(this.global.outputRootDir + this.global.AutoOutputDir) + "LN_reference";
      var ref_name = ref_dir + "/" + this.ppar.win_prefix + "LN_reference_" + filter + ".xisf";
      var xnml_files = ref_files.map((name) => this.generateNewFileName(name, ref_dir, "", ".xnml"));
      var remove_xnml_files = () => xnml_files.forEach((name) => { if (File.exists(name)) { File.remove(name); } });
      var integration_id = null;
      var err_txt = null;

      try {
            this.util.ensureDir(ref_dir);
            remove_xnml_files();

            var LN = this.newLocalNormalization(best_image, ref_files.map((name) => [ true, name ]), ref_dir);
            LN.executeGlobal();

            if (!xnml_files.every((name) => File.exists(name))) {
                  err_txt = "could not normalize all images";
            } else {
                  var P = new ImageIntegration;
                  P.images = ref_files.map((name, i) => [ true, name, "", xnml_files[i] ]); // [ enabled, path, drizzlePath, localNormalizationDataPath ]
                  P.combination = ImageIntegration.Average;
                  P.weightMode = ImageIntegration.PSFSignalWeight;
                  this.setImageIntegrationWeightOvershoot(P);
                  P.minWeight = 0;
                  P.normalization = ImageIntegration.AdditiveWithScaling;
                  // Automatic rejection by the number of images like in WBPP, the user option is for all images
                  P.rejection = this.getAutoRejection(ref_files.length, false).algorithm;
                  P.rejectionNormalization = ImageIntegration.LocalRejectionNormalization;
                  P.rangeClipLow = true;
                  P.rangeLow = 0;
                  P.generateRejectionMaps = false;
                  P.generateDrizzleData = false;
                  P.subtractPedestals = false;        // Pedestal is already subtracted in local normalization files
                  this.setImageIntegrationMemorySizes(P);

                  if (!P.executeGlobal()) {
                        err_txt = "ImageIntegration failed";
                  } else {
                        integration_id = P.integrationImageId;
                        this.util.closeOneWindowById(P.highRejectionMapImageId);
                        this.util.closeOneWindowById(P.lowRejectionMapImageId);
                        this.util.closeOneWindowById(P.slopeMapImageId);
                        this.printAndSaveProcessValues(P, "LN_reference_" + filter);
                        if (!ImageWindow.windowById(integration_id).saveAs(ref_name, false, false, false, false)) {
                              err_txt = "could not save " + ref_name;
                        }
                  }
            }
      } catch (e) {
            err_txt = e.toString();
      }
      if (integration_id != null) {
            this.util.closeOneWindowById(integration_id);
      }
      remove_xnml_files();
      this.checkCancel();

      if (err_txt != null) {
            this.util.addWarningStatus("Integrated reference for local normalization was not created for filter " + filter + ", using a single image as a reference: " + err_txt);
            return best_image;
      }
      this.util.addProcessingStep("Local normalization reference for filter " + filter + " is integrated from " + ref_files.length + " best images");
      return ref_name;
}

// Get local normalization data file for an image. It is next to the image, or in the
// output directory where LocalNormalization writes it.
getLocalNormalizationFile(imagePath)
{
      var xnml_file = File.changeExtension(imagePath, ".xnml");
      if (File.exists(xnml_file)) {
            return xnml_file;
      }
      return this.generateNewFileName(imagePath, this.global.outputRootDir + this.global.AutoOutputDir, "", ".xnml");
}

linearFitImage(refViewId, targetId, add_to_flowchart = false)
{
      if (refViewId == targetId) {
            return;
      }
      this.util.addProcessingStepAndStatusInfo("Run linear fit on " + targetId + " using " + refViewId + " as reference");
      if (refViewId == null || targetId == null) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("No image for linear fit, maybe some previous step like star alignment failed");
      }

      if (add_to_flowchart) {
            var node = this.flowchart.flowchartOperation("LinearFit");
      } else {
            var node = null;
      }

      if (this.global.get_flowchart_data) {
            return;
      }

      var targetWin = ImageWindow.windowById(targetId);
      var P = new LinearFit;
      P.referenceViewId = refViewId;

      targetWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(targetWin.mainView);
      targetWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(targetId), targetWin.mainView.id);

      this.util.setFITSKeyword(targetWin, "AutoLinearfit", "true", "Linear fit was done by AutoIntegrate");
      var refWin = ImageWindow.windowById(refViewId);
      this.util.setFITSKeyword(refWin, "AutoLinearfit", "true", "Linear fit was done by AutoIntegrate");

      this.engine_end_process(node, targetWin, "LinearFit", false);
}

// Drizzle files are images with file extension changed to .xdrz.
runDrizzleIntegration(integrationImageId, images, name, local_normalization)
{
      this.util.addProcessingStepAndStatusInfo("Run DrizzleIntegration");
      var node = this.flowchart.flowchartOperation("DrizzleIntegration", this.par.use_drizzle.auto_selected);

      if (this.global.get_flowchart_data) {
            return this.flowchartNewIntegrationImage(images[0][1], this.ppar.win_prefix + "Integration_" + name);
      }

      var drizzleImages = [];
      for (var i = 0; i < images.length; i++) {
            drizzleImages[i] = [];
            drizzleImages[i][0] = images[i][0];                                 // enabled
            drizzleImages[i][1] = File.changeExtension(images[i][1], ".xdrz");      // drizzlePath
            if (local_normalization) {
                  drizzleImages[i][2] = this.getLocalNormalizationFile(images[i][1]); // localNormalizationDataPath
            } else {
                  drizzleImages[i][2] = "";                                     // localNormalizationDataPath
            }
      }

      console.writeln("runDrizzleIntegration, scale " + this.par.drizzle_scale.val + ", dropShrink " + this.par.drizzle_drop_shrink.val + ", useLUT " + this.par.drizzle_fast_mode.val + ", kernelFunction " + this.par.drizzle_function.val, ", enableLocalNormalization " + local_normalization);

      var P = new DrizzleIntegration;
      P.inputData = drizzleImages; // [ enabled, path, localNormalizationDataPath ]
      P.enableLocalNormalization = local_normalization;
      P.scale = this.par.drizzle_scale.val;
      P.dropShrink = this.par.drizzle_drop_shrink.val;
      P.useLUT = this.par.drizzle_fast_mode.val;
      switch (this.par.drizzle_function.val) {
            case 'Square':
                  P.kernelFunction = DrizzleIntegration.Kernel_Square;
                  break;
            case 'Circular':
                  P.kernelFunction = DrizzleIntegration.Kernel_Circular;
                  break;
            case 'Gaussian':
                  P.kernelFunction = DrizzleIntegration.Kernel_Gaussian;
                  break;
            default:
                  this.util.throwFatalError("Unknown drizzle " + this.par.drizzle_function.val);
                  break;
      }
      // P.enableCFA = this.is_color_files && this.local_debayer_pattern != 'None';

      console.writeln("runDrizzleIntegration, P.scale " + P.scale + ", P.dropShrink " + P.dropShrink + ", P.useLUT " + P.useLUT + ", P.kernelFunction " + this.par.drizzle_function.val, ", P.enableLocalNormalization " + P.enableLocalNormalization);

      P.executeGlobal();

      this.printAndSaveProcessValues(P, name);
      this.engine_end_process(node);

      this.util.closeOneWindowById(P.weightImageId);

      var new_name = this.util.windowRename(P.integrationImageId, this.ppar.win_prefix + "Integration_" + name);
      var new_win = ImageWindow.windowById(new_name);

      this.util.copyKeywordsFromWindow(new_win, ImageWindow.windowById(integrationImageId));
      this.setDrizzleKeyword(new_win, this.par.drizzle_scale.val);
      if (this.medianFWHM) {
            this.setMEDFWHMKeyword(new_win, this.medianFWHM * this.par.drizzle_scale.val);
      }

      this.guiUpdatePreviewId(new_name);
      //this.util.addScriptWindow(new_name);
      console.writeln("runDrizzleIntegration new_name " + new_name);
      return new_name;
}

// Protection against abnormally high weights, like in WBPP: Per image method,
// used only with weights computed from image metadata, not with SSWEIGHT keyword.
// Call after P.weightMode is set.
setImageIntegrationWeightOvershoot(P)
{
      if (ImageIntegration.WeightOvershoot_PerImage === undefined) {
            // Older ImageIntegration, no Per image method
            return;
      }
      var protectedWeightModes = [
            ImageIntegration.PSFSignalWeight,
            ImageIntegration.PSFSNR,
            ImageIntegration.PSFScaleSNR,
            ImageIntegration.SNREstimate
      ];
      P.weightOvershootProtection = this.par.imageintegration_weight_overshoot.val && protectedWeightModes.indexOf(P.weightMode) >= 0;
      if (P.weightOvershootProtection) {
            P.weightOvershootMethod = ImageIntegration.WeightOvershoot_PerImage;
            P.weightOvershootThreshold = 0.1;
            P.weightOvershootRemove = this.par.imageintegration_weight_overshoot_reject.val;
            this.util.addProcessingStep("Using ImageIntegration weight overshoot protection" +
                                        (P.weightOvershootRemove ? ", reject abnormally weighted images" : ""));
      }
}

// Automatic rejection algorithm by the number of images, the same rules as in WBPP. For
// bias and dark images Winsorised sigma is used also for large sets. Linear fit is not used
// because the number of rejected good pixels depends a lot on the number of images.
getAutoRejection(numimages, is_bias_or_dark)
{
      if (numimages <= 6) {
            return { algorithm: ImageIntegration.PercentileClip, name: "Percentile" };
      } else if (numimages <= 14 || is_bias_or_dark || ImageIntegration.Rejection_ESD === undefined) {
            return { algorithm: ImageIntegration.WinsorizedSigmaClip, name: "Winsorised sigma" };
      } else {
            return { algorithm: ImageIntegration.Rejection_ESD, name: "ESD" };
      }
}

getRejectionAlgorithm(numimages, is_bias_or_dark = false)
{
      if (this.par.use_clipping.val == 'None') {
            this.util.addProcessingStep("Using no rejection");
            return ImageIntegration.NoRejection;
      } else if (this.par.use_clipping.val == 'Percentile') {
            this.util.addProcessingStep("Using Percentile clip for rejection");
            return ImageIntegration.PercentileClip;
      } else if (this.par.use_clipping.val == 'Sigma') {
            this.util.addProcessingStep("Using Sigma clip for rejection");
            return ImageIntegration.SigmaClip;
      } else if (this.par.use_clipping.val == 'Winsorised sigma') {
            this.util.addProcessingStep("Using Winsorised sigma clip for rejection");
            return ImageIntegration.WinsorizedSigmaClip;
      } else if (this.par.use_clipping.val == 'Averaged sigma') {
            this.util.addProcessingStep("Using Averaged sigma clip for rejection");
            return ImageIntegration.AveragedSigmaClip;
      } else if (this.par.use_clipping.val == 'Linear fit') {
            this.util.addProcessingStep("Using Linear fit clip for rejection");
            return ImageIntegration.LinearFit;
      } else if (this.par.use_clipping.val == 'ESD') {
            this.util.addProcessingStep("Using ESD clip for rejection");
            return ImageIntegration.Rejection_ESD;
      } else if (this.par.use_clipping.val == 'Auto2') {
            var auto_rejection = this.getAutoRejection(numimages, is_bias_or_dark);
            this.util.addProcessingStep("Auto2 using " + auto_rejection.name + " clip for rejection");
            return auto_rejection.algorithm;
      } else {
            /* this.par.use_clipping.val == 'Auto1' */
            if (numimages < 8) {
                  this.util.addProcessingStep("Auto1 using Percentile clip for rejection");
                  return ImageIntegration.PercentileClip;
            } else {
                  this.util.addProcessingStep("Auto1 using Sigma clip for rejection");
                  return ImageIntegration.SigmaClip;
            }
      }
}

// Check if a file is an already integrated master image, for example a WBPP
// master light. Master files have a file name starting with master or an
// IMAGETYP keyword like Master Light. File name suffixes added by AutoIntegrate,
// like _cc and _r, do not change the start of the name.
isMasterImageFile(filePath)
{
      if (File.extractName(filePath).toLowerCase().startsWith("master")) {
            return true;
      }
      var keywords = this.getFileKeywords(filePath);
      for (var i = 0; i < keywords.length; i++) {
            if (keywords[i].name == "IMAGETYP" && keywords[i].strippedValue.trim().toLowerCase().startsWith("master")) {
                  return true;
            }
      }
      return false;
}

// Returns true if all light files are integrated master images
isMasterLightFiles(fileNames)
{
      if (fileNames == null || fileNames.length == 0) {
            return false;
      }
      for (var i = 0; i < fileNames.length; i++) {
            if (!this.isMasterImageFile(fileNames[i])) {
                  return false;
            }
      }
      return true;
}

// ImageIntegration needs at least three different files. PixInsight detects
// duplicate file names so we can no longer just duplicate image names.
// Returns true if there is only one file and integration should be skipped.
// With two files throws an error and the user must duplicate one file manually.
checkIntegrationImageCount(images, name)
{
      var unique_files = [];
      for (var i = 0; i < images.length; i++) {
            if (unique_files.indexOf(images[i][1]) == -1) {
                  unique_files[unique_files.length] = images[i][1];
            }
      }
      if (unique_files.length == 1) {
            if (this.isMasterImageFile(unique_files[0])) {
                  this.util.addProcessingStep("Image " + name + " is an integrated master image, ImageIntegration is not needed");
            } else {
                  this.util.addWarningStatus("Only one file for " + name + ", skipping ImageIntegration and using the image as is");
            }
            return true;
      }
      if (unique_files.length == 2) {
            this.util.throwFatalError("Only two files for " + name + ", ImageIntegration needs at least three files. " +
                                      "Make a copy of one of the files with a different file name and add it to the file list: " +
                                      unique_files[0] + ", " + unique_files[1]);
      }
      return false;
}

// Use a single image as an integrated image when there is nothing to integrate.
useSingleImageAsIntegration(fileName, name)
{
      if (this.par.use_drizzle.val && name != 'LDD') {
            if (this.isMasterImageFile(fileName)) {
                  this.util.addProcessingStep("Image " + name + " is an integrated master image, DrizzleIntegration is not needed");
            } else {
                  this.util.addWarningStatus("Only one file for " + name + ", skipping DrizzleIntegration");
            }
      }
      var imgWin = this.util.openImageWindowFromFile(fileName);
      if (imgWin.bitsPerSample != 32 || !imgWin.isFloatSample) {
            // ImageIntegration output is always 32 bit float, use the same format so
            // further processing does not lose precision with 16 bit integer images
            console.writeln("useSingleImageAsIntegration, convert " + imgWin.bitsPerSample + " bit " + (imgWin.isFloatSample ? "float" : "integer") + " image to 32 bit float");
            imgWin.setSampleFormat(32, true);
      }
      imgWin.show();

      var new_name = this.util.windowRename(imgWin.mainView.id, this.ppar.win_prefix + "Integration_" + name);
      var new_win = ImageWindow.windowById(new_name);

      this.setAutoIntegrateFilters(new_name, [ new_name ]);
      if (this.medianFWHM) {
            this.setMEDFWHMKeyword(new_win, this.medianFWHM);
      }
      this.setAutoIntegrateVersionIfNeeded(new_win);
      this.setImagetypKeyword(new_win, "Master light");

      this.guiUpdatePreviewId(new_name);
      console.writeln("useSingleImageAsIntegration, " + fileName + ", new name " + new_name);
      return new_name;
}

runFastIntegration(integration_images, name, refImage)
{
      if (this.global.pixinsight_version_num < 1080902) {
            this.util.throwFatalError("FastIntegration requires PixInsight 1.8.9-2 or later");
      }
      this.util.addProcessingStepAndStatusInfo("FastIntegration reference image " + refImage);
      console.writeln("runFastIntegration input[0] " + integration_images[0][1]);
      var node = this.flowchart.flowchartOperation("FastIntegration");

      if (this.global.get_flowchart_data) {
            return this.flowchartNewIntegrationImage(integration_images[0][1], this.ppar.win_prefix + "Integration_" + name);
      }

      var targets = [];
      for (var i = 0; i < integration_images.length; i++) {
            targets[targets.length] = [ true, integration_images[i][1] ];    // enabled, image
      }

      var P = new FastIntegration;
      P.referenceImage = refImage;
      P.targets = targets;
      if (this.par.use_drizzle.val) {
            console.writeln("generate drizzle data");
            P.generateDrizzleData = true; /* Generate .xdrz files. */
      } else {
            P.generateDrizzleData = false;
      }
      P.generateRejectionMaps = false;
      P.outputDirectory = this.global.outputRootDir + this.global.AutoOutputDir;
      P.outputPostfix = "_r";
      P.overwriteExistingFiles = true;
      // Defaults from FBPP
      P.preciseAlignmentEnabled = false;
      P.useROI = false;

      // Other useful settings
      // P.weightingEnabled = true; // default false

      // Configuration settings
      P.rejectionFluxRatio = this.par.fastintegration_max_flux.val;          // default 0.5, AutoIntegrate default changed from 0.35 to 0.5
      P.maxStarSearchIterations = this.par.fastintegration_iterations.val;   // default 1, AutoIntegrate default 1
      P.medianErrorTolerance = this.par.fastintegration_errortolerance.val;  // default 1.5, AutoIntegrate default 1.5

      /*
       * Read-only properties
       *
       P.outputData = [ // outputImage, outputMask, totalPairMatches, inliers, overlapping, regularity, quality, rmsError, rmsErrorDev, peakErrorX, peakErrorY, H11, H12, H13, H21, H22, H23, H31, H32, H33, referenceStarX, referenceStarY, targetStarX, targetStarY
       ];
       */

      var succ = P.executeGlobal();

      if (this.par.debug.val) {
            console.writeln("P.outputData = [ // registeredImage, outputDrizzleFile, fastAlignment, totalPairMatches, medianError, peakError, H11, H12, H13, H21, H22, H23, H31, H32, H33, referenceStarX, referenceStarY, targetStarX, targetStarY, targetStarFlux ]");
            console.writeln("P.outputData = " + JSON.stringify(P.outputData));
      }

      this.printAndSaveProcessValues(P, name);
      this.engine_end_process(node);

      if (!succ) {
            this.util.throwFatalError("FastIntegration failed at executeGlobal");
      }

      var w = this.util.findWindowStartsWith("FastIntegrationMaster");
      if (w != null) {
            var master_name = w.mainView.id;
      } else {
            this.util.throwFatalError("FastIntegration failed, no output window found");
      }

      console.writeln("Rename FastIntegration master " + master_name + " to " + this.ppar.win_prefix + "Integration_" + name);  

      var new_name = this.util.windowRename(master_name, this.ppar.win_prefix + "Integration_" + name);

      this.util.addProcessingStep("runFastIntegration, " + targets.length + " files");
      console.writeln("output " + new_name);

      this.util.copyKeywordsFromFile(new_name, refImage);

      // FastIntegration keeps IMAGETYP of the reference image
      this.setImagetypKeyword(ImageWindow.windowById(new_name), "Master light");

      return new_name;
}

// Get drizzle files written by FastIntegration. They are in the output directory with
// postfix _r. Images that FastIntegration could not align have no drizzle file.
getFastIntegrationDrizzleImages(integration_images, name)
{
      if (this.global.get_flowchart_data) {
            return integration_images;
      }
      var drizzle_images = [];
      for (var i = 0; i < integration_images.length; i++) {
            var xdrz_file = this.generateNewFileName(integration_images[i][1], this.global.outputRootDir + this.global.AutoOutputDir, "_r", ".xdrz");
            if (File.exists(xdrz_file)) {
                  drizzle_images[drizzle_images.length] = [ true, xdrz_file ];
            } else {
                  this.util.addWarningStatus("DrizzleIntegration skipping image " + integration_images[i][1] + ", no drizzle file " + xdrz_file);
            }
      }
      if (drizzle_images.length == 0) {
            this.util.throwFatalError("DrizzleIntegration failed, no drizzle files from FastIntegration for " + name);
      }
      return drizzle_images;
}

runFastIntegrationEx(integration_images, name, refImage)
{
      var id = this.runFastIntegration(integration_images, name, refImage)
      if (this.par.use_drizzle.val && name != 'LDD') {
            this.guiUpdatePreviewId(id);
            id = this.util.windowRename(id, id + "_tmp");
            var drizzle_images = this.getFastIntegrationDrizzleImages(integration_images, name);
            var new_id = this.runDrizzleIntegration(id, drizzle_images, name, false);
            this.util.closeOneWindowById(id);
            id = new_id;
      }
      return id;
}

// Optionally set ImageIntegration buffer and stack sizes. Value 0 uses the
// default. ImageIntegration ignores buffer and stack sizes when autoMemorySize
// is true, so it is disabled when a size is given.
setImageIntegrationMemorySizes(P)
{
      var bufferSize = this.par.imageintegration_buffer_size.val;
      var stackSize = this.par.imageintegration_stack_size.val;
      if (bufferSize <= 0 && stackSize <= 0) {
            return;
      }
      P.autoMemorySize = false;
      if (bufferSize > 0) {
            P.bufferSizeMB = bufferSize;
      }
      if (stackSize > 0) {
            P.stackSizeMB = stackSize;
      }
      console.writeln("ImageIntegration memory sizes, bufferSizeMB " + P.bufferSizeMB + ", stackSizeMB " + P.stackSizeMB + ", autoMemorySize false");
}

runBasicIntegration(images, name, local_normalization)
{
      var node = this.flowchart.flowchartOperation("ImageIntegration");

      if (this.global.get_flowchart_data) {
            return this.flowchartNewIntegrationImage(images[0][1], "Integration");
      }

      var P = new ImageIntegration;

      var savedWeightMode = P.weightMode;

      P.images = images; // [ enabled, path, drizzlePath, localNormalizationDataPath ]
      if (this.ssweight_set && this.par.use_imageintegration_ssweight.val) {
            this.util.addProcessingStep("Using SSWEIGHT for ImageIntegration weightMode");
            P.weightMode = ImageIntegration.KeywordWeight;
            P.weightKeyword = "SSWEIGHT";
      }
      switch (this.par.integration_combination.val) {
            case 'Average':
                  P.combination = ImageIntegration.Average;
                  break;
            case 'Median':
                  P.combination = ImageIntegration.Median;
                  break;
            case 'Minimum':
                  P.combination = ImageIntegration.Minimum;
                  break;
            case 'Maximum':
                  P.combination = ImageIntegration.Maximum;
                  break;
            case 'Biweight location':
                  if (ImageIntegration.BiweightLocation !== undefined) {
                        // Biweight location parameters use ImageIntegration defaults
                        P.combination = ImageIntegration.BiweightLocation;
                        P.generateBiweightRejectionMaps = false;
                  } else {
                        console.warningln("Biweight location combination needs ImageIntegration 1.8.0 or newer, using Average");
                        P.combination = ImageIntegration.Average;
                  }
                  break;
            default:
                  P.combination = ImageIntegration.Average;
                  break;
      }

      this.setImageIntegrationWeightOvershoot(P);

      P.minWeight = this.par.ssweight_limit.val;     /* Default: 0.005, we use the value from the script parameter */
      if (local_normalization) {
            this.util.addProcessingStep("Using LocalNormalization for ImageIntegration normalization");
            P.normalization = ImageIntegration.LocalNormalization;
      } else if (this.par.imageintegration_normalization.val == 'Additive') {
            this.util.addProcessingStep("Using AdditiveWithScaling for ImageIntegration normalization");
            P.normalization = ImageIntegration.AdditiveWithScaling;
      } else if (this.par.imageintegration_normalization.val == 'Adaptive') {
            this.util.addProcessingStep("Using AdaptiveNormalization for ImageIntegration normalization");
            P.normalization = ImageIntegration.AdaptiveNormalization;
      } else {
            this.util.addProcessingStep("Using NoNormalization for ImageIntegration normalization");
            P.normalization = ImageIntegration.NoNormalization;
      }
      if (name == 'LDD') {
            // Integration for LDDEngine, do not use rejection
            P.rejection = ImageIntegration.NoRejection;
      } else {
            P.rejection = this.getRejectionAlgorithm(images.length);
      }
      if (local_normalization) {
            P.rejectionNormalization = ImageIntegration.LocalRejectionNormalization;
      } else if (0 && this.par.imageintegration_normalization.val == 'Adaptive') {
            // Using AdaptiveRejectionNormalization seem to abort ImageIntegration with bad data sets
            P.rejectionNormalization = ImageIntegration.AdaptiveRejectionNormalization;
      } else {
            P.rejectionNormalization = ImageIntegration.Scale;
      }
      P.clipLow = !this.par.skip_imageintegration_clipping.val;            // def: true
      P.clipHigh = !this.par.skip_imageintegration_clipping.val;           // def: true
      P.rangeClipLow = !this.par.skip_imageintegration_clipping.val;       // def: true
      if (name == 'LDD') {
            P.generateDrizzleData = false;
      } else {
            P.generateDrizzleData = this.par.use_drizzle.val || this.par.generate_xdrz.val;
      }
      P.pcClipLow = this.par.percentile_low.val;
      P.pcClipHigh = this.par.percentile_high.val;
      P.sigmaLow = this.par.sigma_low.val;
      P.sigmaHigh = this.par.sigma_high.val;
      P.winsorizationCutoff = this.par.winsorised_cutoff.val;
      P.linearFitLow = this.par.linearfit_low.val;
      P.linearFitHigh = this.par.linearfit_high.val;
      P.esdOutliersFraction = this.par.ESD_outliers.val;
      P.esdAlpha = this.par.ESD_significance.val;

      P.largeScaleClipHigh = this.par.large_scale_pixel_rejection_high.val;
      if (this.par.large_scale_pixel_rejection_high.val) {
            console.writeln("Using large scale pixel rejection high");
      }
      P.largeScaleClipLow = this.par.large_scale_pixel_rejection_low.val;
      if (this.par.large_scale_pixel_rejection_low.val) {
            console.writeln("Using large scale pixel rejection low");
      }

      // P.esdLowRelaxation = this.par.ESD_lowrelaxation.val; deprecated, use default for old version

      if (local_normalization) {
            // With local normalization the pedestal is already subtracted
            P.subtractPedestals = false;
      } else {
            P.subtractPedestals = true;
      }

      this.setImageIntegrationMemorySizes(P);

      try {
            var succ = P.executeGlobal();
            if (!succ) {
                  this.util.throwFatalError("ImageIntegration failed");
            }
      } catch (e) {
            console.criticalln("ImageIntegration failed, " + e.toString());
            throw e;
      }

      this.util.closeOneWindowById(P.highRejectionMapImageId);
      this.util.closeOneWindowById(P.lowRejectionMapImageId);
      this.util.closeOneWindowById(P.slopeMapImageId);

      this.printProcessValues(P, name);

      // For saving restore original weight mode
      // In manual mode we have no way of writing SSWEIGHT to the output images
      P.weightMode = savedWeightMode;
      this.saveProcessValues(P, name);
      
      this.engine_end_process(node);

      this.util.copyKeywordsFromFile(P.integrationImageId, images[0][1]);

      /* Set the filter keyword for the integration image.
       */
      this.setAutoIntegrateFilters(P.integrationImageId, [ P.integrationImageId ]);
      if (this.medianFWHM) {
            this.setMEDFWHMKeyword(ImageWindow.windowById(P.integrationImageId), this.medianFWHM);
      }

      let win = this.util.findWindow(P.integrationImageId);
      this.setAutoIntegrateVersionIfNeeded(win);
      this.setImagetypKeyword(win, "Master light");

      return P.integrationImageId;
}

setAutoIntegrateFilters(target_id, idlist)
{
      console.writeln("setAutoIntegrateFilters, target_id " + target_id + ", idlist " + idlist);
      var filter_keywords = "";
      for (var i = 0; i < idlist.length; i++) {
            var win = ImageWindow.windowById(idlist[i]);
            var filter_keyword = this.util.getKeywordValue(win, "AutoIntegrateFilters");
            if (filter_keyword == null) {
                  var filter = this.util.getKeywordValue(win, "FILTER");
                  filter_keyword = this.getFilterKeywordForImage(filter, target_id, '');
            }
            if (filter_keyword) {
                  if (filter_keywords.length > 0) {
                        filter_keywords += ",";
                  }
                  filter_keywords += filter_keyword;
            }
      }
      var win = ImageWindow.windowById(target_id);
      this.util.setFITSKeyword(win, "AutoIntegrateFilters", filter_keywords, "Filters used");
      console.writeln("setAutoIntegrateFilters, target_id " + target_id + ", filter_keywords " + filter_keywords);
}

getAutoIntegrateFilters(imgWindow)
{
      console.writeln("getAutoIntegrateFilters, imgWindow " + imgWindow.mainView.id);
      var filter_keywords = this.util.getKeywordValue(imgWindow, "AutoIntegrateFilters");
      if (filter_keywords == null) {
            return "";
      } else {
            return filter_keywords;
      }
}

// Check is all RGB filters are listed in the image
checkRGBfilters(imgWindow)
{
      var filter_keywords = this.getAutoIntegrateFilters(imgWindow);
      var rgb_filters = ["R", "G", "B"];
      for (var i = 0; i < rgb_filters.length; i++) {
            if (filter_keywords.indexOf(rgb_filters[i]) === -1) {
                  console.writeln("Missing RGB filter: " + rgb_filters[i]);
                  return false;
            }
      }
      return true;
}

checkOSCfilter(imgWindow)
{
      var filter_keywords = this.getAutoIntegrateFilters(imgWindow);
      if (filter_keywords.indexOf("C") === -1) {
            return false;
      } else {
            return true;
      }
}

runImageIntegrationEx(images, name, local_normalization)
{
      var integrationImageId = this.runBasicIntegration(images, name, local_normalization);

      if (this.global.get_flowchart_data && name != 'LDD' && this.isAutoDrizzleCandidate() && this.autoDrizzleSettingsReason() == null) {
            // Drizzle is decided during processing, renamed or removed then
            var node = this.flowchart.flowchartOperation(this.autoDrizzleName);
            this.engine_end_process(node);
      }
      if (this.par.use_drizzle.val && name != 'LDD') {
            this.guiUpdatePreviewId(integrationImageId);
            integrationImageId = this.util.windowRename(integrationImageId, integrationImageId + "_tmp");
            var new_id = this.runDrizzleIntegration(integrationImageId, images, name, local_normalization);
            console.writeln("runImageIntegrationEx completed, new name " + new_id);
            this.util.closeOneWindowById(integrationImageId);
            return new_id;
      } else {
            var new_name = this.util.windowRename(integrationImageId, this.ppar.win_prefix + "Integration_" + name);
            console.writeln("runImageIntegrationEx completed, new name " + new_name);
            this.guiUpdatePreviewId(new_name);
            return new_name
      }
}

checkFilesExist(imagearray)
{
      var succp = true;

      for (var i = 0; i < imagearray.length; i++) {
            if (!File.exists(imagearray[i])) {
                  console.criticalln("Error, could not find image file " + imagearray[i]);
                  succp = false;
            }
      }
      return succp;
}

// Find the image whose background (ImageAnalysis measurementMedian) is closest
// to the median background of the set. This minimizes average normalization
// corrections in LocalNormalization. Falls back to best_image if measurements
// are not available (ImageAnalysis was not run).
findLocalNormalizationReference(images, best_image)
{
      var col = this.measurementColumns();
      var indexPath = col.path;
      var indexMedian = col.median;

      if (this.global.saved_measurements == null || this.global.saved_measurements.length == 0) {
            console.writeln("findLocalNormalizationReference, no saved measurements, using best_image");
            return best_image;
      }

      // Match each image to its ImageAnalysis median value by base filename
      var medians = [];
      for (var i = 0; i < images.length; i++) {
            var imgName = File.extractName(images[i][1]);
            for (var j = 0; j < this.global.saved_measurements.length; j++) {
                  var measName = File.extractName(this.global.saved_measurements[j][indexPath]);
                  if (measName.startsWith(imgName) || imgName.startsWith(measName)) {
                        medians[medians.length] = { path: images[i][1], median: this.global.saved_measurements[j][indexMedian] };
                        break;
                  }
            }
      }

      if (medians.length == 0) {
            console.writeln("findLocalNormalizationReference, no matching measurements found, using best_image");
            return best_image;
      }

      // Sort by median value and pick the middle image
      medians.sort(function(a, b) { return a.median - b.median; });
      var mid = Math.floor(medians.length / 2);
      var refImage = medians[mid].path;

      this.util.addProcessingStep("LocalNormalization reference (median background): " + File.extractName(refImage) + " (median=" + medians[mid].median.toFixed(6) + ")");
      console.writeln("findLocalNormalizationReference, selected " + refImage);
      return refImage;
}

runImageIntegrationNormalized(images, best_image, name, ssweights)
{
      this.util.addProcessingStepAndStatusInfo("ImageIntegration with LocalNormalization");

      if (0) {
            /* Does not always improve results and can cause problems if the reference image has bad measurements, so we disable it for now. */
            var localnorm_ref = this.findLocalNormalizationReference(images, best_image);
      } else {
            var localnorm_ref = best_image;
      }
      var localnorm_result = this.runLocalNormalization(images, localnorm_ref, name, ssweights);

      console.writeln("Using local normalized data in image integration, " + images.length + " files");
      
      var norm_images = [];
      for (var i = 0; i < images.length; i++) {
            var oneimage = [];
            var imagearray = [];    // For checking file existence
            oneimage[0] = true;                                   // enabled
            oneimage[1] = images[i][1];                           // path
            imagearray[imagearray.length] = oneimage[1];
            if (this.par.use_drizzle.val) {
                  oneimage[2] = File.changeExtension(images[i][1], ".xdrz"); // drizzlePath
                  imagearray[imagearray.length] = oneimage[2];
            } else {
                  oneimage[2] = "";                                     // drizzlePath
            }
            if (localnorm_result) {
                  oneimage[3] = this.getLocalNormalizationFile(images[i][1]);    // localNormalizationDataPath
                  imagearray[imagearray.length] = oneimage[3];
            } else {
                  oneimage[3] = null;
            }
            if (this.global.get_flowchart_data || this.checkFilesExist(imagearray)) {
                  norm_images[norm_images.length] = oneimage;
            } else {
                  this.util.addWarningStatus("ImageIntegration with LocalNormalization skipping image " + imagearray[0]);
            }
      }
      if (norm_images.length == 0) {
            this.util.throwFatalError("ImageIntegration with LocalNormalization failed for " + name + ", drizzle or local normalization files are missing for all images");
      }
      console.writeln("runImageIntegrationNormalized, " + norm_images[0][1] + ", " + norm_images[0][3]);

      return this.runImageIntegrationEx(norm_images, name, localnorm_result);
}

runImageIntegration(channel_images, name, save_to_file, flowchartname)
{
      var images = channel_images.images;
      if (images == null || images.length == 0) {
            return null;
      }
      this.util.addProcessingStepAndStatusInfo("Image " + name + " integration on " + images.length + " files");
      this.flowchart.flowchartChildBegin(flowchartname ? flowchartname : name);
      this.autoLocalNormalizationFlowchart(name);
      if (!this.global.get_flowchart_data) {
            var single_image = this.checkIntegrationImageCount(images, name);
      } else {
            // Files are filtered for flowchart, check the original number of files
            var single_image = this.flowchart_light_file_counts[name == 'RGB' ? 'C' : name] == 1;
      }

      if (single_image) {
            // Show in the flowchart that integration was skipped, with a master
            // image integration is already done
            var master_image = this.isMasterImageFile(images[0][1]);
            var node = this.flowchart.flowchartOperation(master_image ? "ImageIntegration:master" : "ImageIntegration:skipped");
            if (this.global.get_flowchart_data) {
                  // Single image is used as is, so it keeps its astrometric solution
                  var image_id = this.flowchartNewIntegrationImage(images[0][1], this.ppar.win_prefix + "Integration_" + name, true);
            } else {
                  var image_id = this.useSingleImageAsIntegration(images[0][1], name);
                  this.engine_end_process(node, null, null, false);
            }

      } else if (!this.useLocalNormalization(name)) {
            if (this.par.use_drizzle.val) {
                  var drizzleImages = [];
                  for (var i = 0; i < images.length; i++) {
                        drizzleImages[i] = [];
                        drizzleImages[i][0] = images[i][0];      // enabled
                        drizzleImages[i][1] = images[i][1];      // path
                        drizzleImages[i][2] = File.changeExtension(images[i][1], ".xdrz"); // drizzlePath
                        drizzleImages[i][3] = null;                                   // localNormalizationDataPath
                  }
                  var integration_images = drizzleImages;
            } else {
                  var integration_images = [];
                  for (var i = 0; i < images.length; i++) {
                        integration_images[i] = [];
                        integration_images[i][0] = images[i][0];      // enabled
                        integration_images[i][1] = images[i][1];      // path
                        integration_images[i][2] = null;              // drizzlePath
                        integration_images[i][3] = null;              // localNormalizationDataPath
                  }
            }

            if (this.par.use_fastintegration.val) {
                  var image_id = this.runFastIntegrationEx(integration_images, name, this.global.best_image);
            } else {
                  var image_id = this.runImageIntegrationEx(integration_images, name, false);
            }

      } else {
            var image_id = this.runImageIntegrationNormalized(images, channel_images.best_image, name, channel_images.ssweights);
      }
      if (save_to_file) {
            this.save_id_list.push([image_id, image_id]);
      }
      this.util.runGarbageCollection();
      this.flowchart.flowchartChildEnd(flowchartname ? flowchartname : name);
      if (!this.global.get_flowchart_data) {
            // Update statistics to the image metadata
            // Add exposure time and number of images to the image metadata
            var win = ImageWindow.windowById(image_id);
            if (win != null) {
                  this.util.setFITSKeywords(win, [
                        { name: "AutoIntegrateExposure", value: channel_images.exptime.toString(), comment: "Exposure time in seconds" },
                        { name: "AutoIntegrateNumImages", value: images.length.toString(), comment: "Number of images used for integration" } ]);
            }
      }
      console.writeln("runImageIntegration completed, new name " + image_id);
      return image_id;
}

// Get total exposure time from exposure times of each channel. If channels are extracted from
// color files then all channels have the same exposures and they are counted only once.
getTotalExptime(channel_exptimes)
{
      if (this.channels_extracted) {
            return Math.max(0, ...channel_exptimes);
      }
      return channel_exptimes.reduce((sum, exptime) => sum + exptime, 0);
}

// Calculate exptime and numimages from keywords in integrated images
setIntegrationInfoKeywords(imageId)
{
      var targetWin = ImageWindow.windowById(imageId);
      if (targetWin == null) {
            console.criticalln("Error, could not find image window for " + imageId);
            return;
      }
      var channel_exptimes = [];
      var numImages = 0;
      var image_ids = [ this.L_id, this.R_id, this.G_id, this.B_id, this.H_id, this.S_id, this.O_id, this.RGB_color_id ];

      for (var i = 0; i < image_ids.length; i++) {
            var id = image_ids[i];
            if (id == null) {
                  continue;
            }
            var win = ImageWindow.windowById(image_ids[i]);
            if (win == null) {
                  console.criticalln("Error, could not find image window for " + image_ids[i]);
                  continue;
            }
            var exp = this.util.getKeywordValue(win, "AutoIntegrateExposure");
            if (exp == null) {
                  if (!this.global.get_flowchart_data) {
                        console.criticalln("Error, could not find AutoIntegrateExposure keyword in " + image_ids[i]);
                  }
                  continue;
            }
            channel_exptimes.push(parseInt(exp));
            var num = this.util.getKeywordValue(win, "AutoIntegrateNumImages");
            if (num == null) {
                  if (!this.global.get_flowchart_data) {
                        console.criticalln("Error, could not find AutoIntegrateNumImages keyword in " + image_ids[i]);
                  }
                  continue;
            }
            numImages += parseInt(num);
      }
      this.util.setFITSKeywords(targetWin, [
            { name: "AutoIntegrateExposure", value: this.getTotalExptime(channel_exptimes).toString(), comment: "Exposure time in seconds" },
            { name: "AutoIntegrateNumImages", value: numImages.toString(), comment: "Number of images used for integration" } ]);
}

cropHandleDrizzle(name)
{
      console.writeln("Drizzle is used, expand the crop source image by " + this.par.drizzle_scale.val + "x for Crop");
      var win = ImageWindow.windowById(name);
      var P = new IntegerResample;
      P.zoomFactor = this.par.drizzle_scale.val;
      P.noGUIMessages = true;
      win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(win.mainView, false);
      win.mainView.endProcess();
}

runImageIntegrationForCrop(images)
{
      console.noteln("ImageIntegration to find area common to all images");
      console.writeln("images[0]=" + images[0][1]);

      if (this.global.get_flowchart_data) {
            // we should have this.par.crop_use_rejection_low.val == false here
            var id = this.flowchartNewIntegrationImage(images[0][1], this.ppar.win_prefix + this.global.crop_info_image_name);
            return { integrated_image_id: id, rejection_map_id: id };
      }

      // images is [ enabled, path ], convert it to [ enabled, path, drizzlePath, localNormalizationDataPath ] for ImageIntegration
      for (var i = 0; i < images.length; i++) {
            images[i][2] = null; // drizzlePath
            images[i][3] = null; // localNormalizationDataPath
      }

      var P = new ImageIntegration;

      // The commented properties are normally defaults, not set because the defaults could
      // be changed by the developer of ImageIntegration and should not impact this process
      // (hopefully).
      P.images = images; // [ enabled, path, drizzlePath, localNormalizationDataPath ]
      // P.inputHints = "fits-keywords normalize raw cfa signed-is-physical"; //Default, maybe should force normalize
      P.combination = ImageIntegration.Minimum;
      // P.weightMode = ImageIntegration.PSFSignalWeight;
      // P.weightKeyword = "";
      // P.weightScale = ImageIntegration.WeightScale_BWMV;
      // P.csvWeights = "";
      // P.adaptiveGridSize = 16;
      // P.adaptiveNoScale = false;
      P.minWeight = this.par.ssweight_limit.val;  /* Default: 0.005, we use the value from the script parameter */
      P.ignoreNoiseKeywords = true; // We do not use noise information anyhow
      P.normalization = ImageIntegration.NoNormalization; // Gain time, useless for our  need
      P.rejection = ImageIntegration.NoRejection; // Default, but essential for our needs
      // P.rejectionNormalization = ImageIntegration.Scale;
      // P.minMaxLow = 1;
      // P.minMaxHigh = 1;
      // P.pcClipLow = 0.200;
      // P.pcClipHigh = 0.100;
      // P.sigmaLow = 4.000;
      // P.sigmaHigh = 3.000;
      // P.winsorizationCutoff = 5.000;
      // P.linearFitLow = 5.000;
      // P.linearFitHigh = 4.000;
      // P.esdOutliersFraction = 0.30;
      // P.esdAlpha = 0.05;
      // P.esdLowRelaxation = 1.00;
      // P.rcrLimit = 0.10;
      // P.ccdGain = 1.00;
      // P.ccdReadNoise = 10.00;
      // P.ccdScaleNoise = 0.00;
      P.clipLow = true;
      P.clipHigh = true;
      if (this.par.crop_use_rejection_low.val) {
            P.rangeClipLow = true;
      } else {
            P.rangeClipLow = false; // Save some time especially on short runs.
      }
      P.rangeLow = 0.000000;   // default but ensure it is 0 for correct results in case rangeClipLow is true
      P.rangeClipHigh = false; // default, but ensure we do not clip high to avoid creating black dots.
      // P.rangeHigh = 0.980000;
      // P.mapRangeRejection = true;
      // P.reportRangeRejection = false;
      // P.largeScaleClipLow = false;
      // P.largeScaleClipLowProtectedLayers = 2;
      // P.largeScaleClipLowGrowth = 2;
      // P.largeScaleClipHigh = false;
      // P.largeScaleClipHighProtectedLayers = 2;
      // P.largeScaleClipHighGrowth = 2;
      // P.generate64BitResult = false;
      if (this.par.cropinfo_only.val || this.par.crop_use_rejection_low.val) {
            P.generateRejectionMaps = true;
      } else {
            P.generateRejectionMaps = false;
      }
      // P.generateIntegratedImage = true;
      // P.generateDrizzleData = false;
      if (this.par.cropinfo_only.val || this.par.crop_use_rejection_low.val) {
            P.closePreviousImages = true;
      } else {
            P.closePreviousImages = false; // Could be set to true to automatically suppress previuos result, but they are removed by the script
      }
      this.setImageIntegrationMemorySizes(P); // bufferSizeMB, stackSizeMB, autoMemorySize
      // P.autoMemoryLimit = 0.75; // Performance, left defaults, could be a parameter from an icon
      // P.useROI = false;
      // P.roiX0 = 0;
      // P.roiY0 = 0;
      // P.roiX1 = 0;
      // P.roiY1 = 0;
      P.useCache = true; // Performance, left defaults, could be a parameter from an icon
                  // Effect of cache seems small (10 %) and may even negatively impact this.global
                  // performance as we do not calculate noise and may overwrite good cache data.
                  // Need further study
      P.evaluateSNR = false; // We do not use noise for our integration, save time
      // P.noiseEvaluationAlgorithm = ImageIntegration.NoiseEvaluation_MRS;
      // P.mrsMinDataFraction = 0.010;
      // P.psfStructureLayers = 5;
      // P.psfType = ImageIntegration.PSFType_Moffat4;
      // P.subtractPedestals = false;
      // P.truncateOnOutOfRange = false;
      P.noGUIMessages = true; // Default, but want to be sure as we are not interactive
      P.showImages = true; // To have the image on the workspace
      // P.useFileThreads = true;
      // P.fileThreadOverload = 1.00;
      // P.useBufferThreads = true;
      // P.maxBufferThreads = 0;


      P.executeGlobal();

      console.noteln("Warnings above about 'Inconsistent Instrument:Filter ...' above are normal, as we integrate all filters together");

      // Depending on integration options, some useless maps may be generated, especially low rejection map,
      // With the current integration parameters, these images are not generated,
      if (this.par.debug.val || this.par.cropinfo_only.val || this.par.crop_use_rejection_low.val) {
            this.util.windowShowif(P.lowRejectionMapImageId);
      } else {
            this.util.closeOneWindowById(P.lowRejectionMapImageId);
      }
      if (this.par.debug.val || this.par.cropinfo_only.val) {
            this.util.windowShowif(P.highRejectionMapImageId);
      } else {
            this.util.closeOneWindowById(P.highRejectionMapImageId);
      }
      if (this.par.debug.val || this.par.cropinfo_only.val) {
            this.util.windowShowif(P.slopeMapImageId);
      } else {
            this.util.closeOneWindowById(P.slopeMapImageId);
      }
      // KEEP (P.integrationImageId);

      this.engine_end_process(null);

      //console.writeln("Integration for CROP complete, \n", JSON.stringify(P, null, 2));

      //   console.writeln("highRejectionMapImageId ", P.highRejectionMapImageId)
      //   console.writeln("slopeMapImageId ", P.slopeMapImageId) 
      //   console.writeln("integrationImageId ", P.integrationImageId)
      //   console.writeln("lowRejectionMapImageId ", P.lowRejectionMapImageId)

      //console.writeln("Rename '",P.integrationImageId,"' to ",this.ppar.win_prefix + this.global.crop_info_image_name)
      var new_name = this.util.windowRename(P.integrationImageId, this.ppar.win_prefix + this.global.crop_info_image_name);

      if (this.par.use_drizzle.val && this.par.drizzle_scale.val > 1) {
            this.cropHandleDrizzle(new_name);
            if (this.par.crop_use_rejection_low.val) {
                  this.cropHandleDrizzle(P.lowRejectionMapImageId);
            }
      }
      this.engine_end_process(null);

      this.setAutoIntegrateVersionIfNeeded(this.util.findWindow(new_name));

      if (this.par.crop_use_rejection_low.val) {
            // We use the low rejection map to find the area common to all images
            return { integrated_image_id: new_name, rejection_map_id: P.lowRejectionMapImageId };
      } else {
            return { integrated_image_id: new_name, rejection_map_id: new_name };
      }
}

/* Do not run gradient correction so just make copy of the source window as
 * is done by AutomaticBackgroundExtractor.
 */
noGradientCorrectionCopyWin(win)
{
      var new_win_id = win.mainView.id;
      var fix_postfix = "_map_pm";
      if (new_win_id.endsWith(fix_postfix)) {
            new_win_id = new_win_id.substring(0, new_win_id.length - fix_postfix.length);
      }
      var noGC_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(new_win_id, ["_map", "_combined"], "_processed"));
      this.util.addProcessingStep("No gradient correction for " + win.mainView.id + ", copy to " + noGC_id);
      this.util.addScriptWindow(noGC_id);
      this.util.copyWindow(win, noGC_id);
      return noGC_id;
}

runABEex(win, replaceTarget, postfix, skip_flowchart, degree = null, normalize = null, correction = null)
{
      if (skip_flowchart) {
            var node = null;
      } else {
            var node = this.flowchart.flowchartOperation("AutomaticBackgroundExtractor");
      }
      if (degree == null) {
            degree = this.par.ABE_degree.val;
      }
      if (normalize == null) {
            normalize = this.par.ABE_normalize.val;
      }
      if (correction == null) {
            correction = this.par.ABE_correction.val;
      }
      if (replaceTarget) {
            this.util.addProcessingStepAndStatusInfo("Run ABE on image " + win.mainView.id);
            var GC_id = win.mainView.id;
      } else {
            var GC_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(win.mainView.id, ["_map", "_combined"], postfix));
            this.util.addProcessingStepAndStatusInfo("Run ABE from image " + win.mainView.id + ", target image " + GC_id);
      }
      console.writeln("ABE using degree " + degree + ', correction ' + correction + ", normalize " + normalize);

      var P = new AutomaticBackgroundExtractor;
      P.correctedImageId = GC_id;
      P.replaceTarget = replaceTarget;
      P.discardModel = this.par.GC_output_background_model.val ? false : true;
      if (correction == 'Subtraction') {
            P.targetCorrection = AutomaticBackgroundExtractor.Correction_Subtract;
      } else if (correction == 'Division') {
            P.targetCorrection = AutomaticBackgroundExtractor.Correction_Divide;
      } else {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("Unknown ABE correction " + correction);
      }
      P.polyDegree = degree;
      P.normalize = normalize;

      if (this.par.debug.val) {
            console.writeln("DEBUG: ABE parameters:");
            console.writeln(P.toSource());
      }

      win.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(win.mainView, false);

      win.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(win.mainView.id), win.mainView.id);
      this.engine_end_process(null);

      this.util.addScriptWindow(GC_id);

      if (!replaceTarget) {
            if (this.global.pixinsight_version_num >= 1080902) {
                  var targetWindow = this.util.findWindow(GC_id);
                  if (targetWindow != null) {
                        targetWindow.copyAstrometricSolution(win);
                  }
            }
      }
      this.engine_end_process(node, this.util.findWindow(GC_id), "AutomaticBackgroundExtractor");

      return GC_id;
}

runGCProcess(win, replaceTarget, postfix, from_lights)
{
      if (from_lights) {
            var node = null;
      } else {
            var node = this.flowchart.flowchartOperation("GradientCorrection");
      }
      if (replaceTarget) {
            this.util.addProcessingStepAndStatusInfo("Run GradientCorrection on image " + win.mainView.id);
            var GC_id = win.mainView.id;
      } else {
            var GC_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(win.mainView.id, ["_map", "_combined"], postfix));
            this.util.addProcessingStepAndStatusInfo("Run GradientCorrection from image " + win.mainView.id + ", target image " + GC_id);
            win = this.util.copyWindowEx(win, GC_id, true);
      }
      console.writeln("GradientCorrection using Smoothness " + this.par.gc_smoothness.val + 
                      ', Automatic convergence ' + this.par.gc_automatic_convergence.val +
                      ", Structure Protection " + this.par.gc_structure_protection.val +
                      ", Protection threshold " + this.par.gc_protection_threshold.val + 
                      ", Protection amount " + this.par.gc_protection_amount.val);

      if (this.global.get_flowchart_data) {
            return GC_id;
      }
      
      var P = new GradientCorrection;
      P.scale = this.par.gc_scale.val;
      P.smoothness = this.par.gc_smoothness.val;
      P.protection = this.par.gc_structure_protection.val;
      P.protectionThreshold = this.par.gc_protection_threshold.val;
      P.protectionAmount = this.par.gc_protection_amount.val;
      P.protectionSmoothingFactor = 16;
      P.automaticConvergence = this.par.gc_automatic_convergence.val;
      P.generateProtectionMasks = false;
      P.useSimplification = this.par.gc_simplified_model.val;
      P.simplificationDegree = this.par.gc_simplified_model_degree.val;
      P.generateGradientModel = this.par.GC_output_background_model.val;

      if (this.par.debug.val) {
            this.util.closeOneWindowById(win.mainView.id + "_GC_before");
            this.util.copyWindowEx(win, win.mainView.id + "_GC_before", true);
      }

      var succp = P.executeOn(win.mainView, false);
      if (succp && this.par.debug.val) {
            this.util.closeOneWindowById(win.mainView.id + "_GC_after");
            this.util.copyWindowEx(win, win.mainView.id + "_GC_after", true);
      }

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(win.mainView.id), win.mainView.id);

      if (!succp) {
            // GradientCorrection can fail for example with "Insufficient data to sample gradient".
            // Image is unchanged, use ABE on it so we still get gradient correction.
            // End the GradientCorrection node without an image so that only ABE is
            // saved as a processing step to the image.
            this.util.addWarningStatus("GradientCorrection failed on image " + win.mainView.id + ", using ABE");
            this.engine_end_process(node);
            this.runABEex(win, true, "", true);
            return GC_id;
      }

      this.engine_end_process(node, this.util.findWindow(GC_id), "GradientCorrection");

      return GC_id;
}

// Return Seestar filter name from image keywords, or null if image is not from Seestar.
// Filter is LP for the dual band light pollution filter and IRCUT for the UV/IR cut filter.
getSeestarFilter(win)
{
      var instrument = this.util.getKeywordValue(win, "INSTRUME");
      var telescope = this.util.getKeywordValue(win, "TELESCOP");
      if ((instrument == null || instrument.search(/seestar/i) == -1)
          && (telescope == null || telescope.search(/seestar/i) == -1))
      {
            return null;
      }
      var filter = this.util.getKeywordValue(win, "FILTER");
      return filter == null ? "" : filter.toUpperCase();
}

// Set SPCC and SPFC filter and QE curves using the SPCC filter set and QE curve options.
// With Auto, mono RGB filter data uses Chroma R/G/B curves that are close to typical
// mono RGB filters with the QE curve of common Sony IMX411/455/461/533/571 mono sensors.
// Color/OSC data uses Sony color sensor curves with an ideal QE curve. Seestar data
// uses Seestar LP curves with the LP filter and Seestar sensor curves otherwise.
setSpectrophotometricFilterCurves(P, win)
{
      var filterSet = this.spccFilters.resolveFilterSet(this.par.spcc_filter_set.val, this.is_rgb_files && !this.is_color_files,
                                                        this.getSeestarFilter(win));
      var qe = this.spccFilters.resolveQECurve(this.par.spcc_qe_curve.val, filterSet);
      var red = this.spccFilters.getCurve(filterSet.filters[0]);
      var green = this.spccFilters.getCurve(filterSet.filters[1]);
      var blue = this.spccFilters.getCurve(filterSet.filters[2]);
      var qecurve = this.spccFilters.getCurve(qe.filter);
      console.writeln("SPCC filter set " + filterSet.name + ", QE curve " + qe.name + ", curves from " +
                      (red.database ? this.spccFilters.databaseFile : "built-in copy"));
      P.redFilterTrCurve = red.curve;
      P.redFilterName = red.name;
      P.greenFilterTrCurve = green.curve;
      P.greenFilterName = green.name;
      P.blueFilterTrCurve = blue.curve;
      P.blueFilterName = blue.name;
      P.deviceQECurve = qecurve.curve;
      P.deviceQECurveName = qecurve.name;
}

// Check if a color image is combined from mono filter files so that it is not dual narrowband
// data. The SPCC filter set may be left to a dual narrowband filter from earlier processing.
// Channels extracted from color/OSC files are still dual narrowband data if the red channel
// has H-alpha and the green and blue channels have [O III].
isCombinedFromMonoFilters(win)
{
      if (this.is_color_files) {
            return false;
      }
      var narrowband = this.is_narrowband_files || this.util.getKeywordValue(win, "AutoIntegrateNarrowband") == "true";
      if (!narrowband && !this.is_rgb_files) {
            // File type is not known, for example when started from a color image
            return false;
      }
      if (this.channels_extracted) {
            var mapping = [ this.local_R_mapping, this.local_G_mapping, this.local_B_mapping ].map((m) => String(m).trim()).join(",");
            return narrowband && mapping != "H,O,O";
      }
      return true;
}

// Check if MultiscaleGradientCorrection dual narrowband mode is used for a color image.
// With Auto it is used when the SPCC filter set, or the Seestar LP filter with Auto
// filter set, is a dual narrowband filter that passes the H-alpha and [O III] lines and
// the image is not combined from mono filter files.
useMGCDualNarrowband(win)
{
      var mode = this.par.mgc_dual_narrowband.val;
      if (mode == 'Off') {
            return false;
      }
      if (mode == 'Auto') {
            var filterSet = this.spccFilters.resolveFilterSet(this.par.spcc_filter_set.val, false, this.getSeestarFilter(win));
            if (!filterSet.dual_narrowband) {
                  return false;
            }
            if (this.isCombinedFromMonoFilters(win)) {
                  console.writeln("MultiscaleGradientCorrection dual narrowband, Auto not using filter set " + filterSet.name + " with mono filter files");
                  return false;
            }
            console.writeln("MultiscaleGradientCorrection dual narrowband, Auto using filter set " + filterSet.name);
      }
      if ((new MultiscaleGradientCorrection).dualNarrowbandMode === undefined) {
            this.util.addWarningStatus("MultiscaleGradientCorrection has no dual narrowband mode, update PixInsight to use it");
            return false;
      }
      return true;
}

// MultiscaleGradientCorrection and SpectrophotometricFluxCalibration setup for the image.
// Returns { dual_narrowband, narrowband, marsFilters, wavelengths } where marsFilters and
// wavelengths have one value for mono images and three values for color images.
// - Color images use R, G and B MARS filters, or with dual narrowband mode Ha, OIII and OIII.
// - Color images mapped from narrowband channels, where each channel is a single emission
//   line like in SHO or HOO, use the MARS filter and wavelength of each line.
// - Mono narrowband channel images use the MARS filter and wavelength of their emission line,
//   other mono images use the L MARS filter.
getMGCSetup(win)
{
      var lines = { H: { marsFilter: "Ha", wavelength: 656.3 },
                    O: { marsFilter: "OIII", wavelength: 500.7 },
                    S: { marsFilter: "SII", wavelength: 671.6 } };
      var narrowband_files = this.is_narrowband_files && !this.is_rgb_files && !this.is_color_files;
      if (win.mainView.image.isColor) {
            if (this.useMGCDualNarrowband(win)) {
                  return { dual_narrowband: true, narrowband: true, marsFilters: [ "Ha", "OIII", "OIII" ], wavelengths: [ 656.3, 500.7, 500.7 ] };
            }
            if (narrowband_files) {
                  var mappings = [ this.local_R_mapping, this.local_G_mapping, this.local_B_mapping ];
                  var channel_lines = mappings.map((m) => (m == null ? null : lines[String(m).trim()]));
                  if (channel_lines.every((l) => l != null)) {
                        return { dual_narrowband: false, narrowband: true,
                                 marsFilters: channel_lines.map((l) => l.marsFilter),
                                 wavelengths: channel_lines.map((l) => l.wavelength) };
                  }
            }
            return { dual_narrowband: false, narrowband: narrowband_files, marsFilters: [ "R", "G", "B" ], wavelengths: [ 656.3, 500.7, 500.7 ] };
      }
      var line = lines[this.findChannelFromNameIf(win.mainView.id)];
      if (line) {
            return { dual_narrowband: false, narrowband: true, marsFilters: [ line.marsFilter ], wavelengths: [ line.wavelength ] };
      }
      return { dual_narrowband: false, narrowband: narrowband_files, marsFilters: [ "L" ], wavelengths: [ 656.3 ] };
}

// Set MARS filters from setup to MultiscaleGradientCorrection.
setMGCMARSFilters(P, mgcSetup)
{
      if (mgcSetup.marsFilters.length == 1) {
            P.grayMARSFilter = mgcSetup.marsFilters[0];
      } else {
            P.grayMARSFilter = "L";
            P.redMARSFilter = mgcSetup.marsFilters[0];
            P.greenMARSFilter = mgcSetup.marsFilters[1];
            P.blueMARSFilter = mgcSetup.marsFilters[2];
      }
      this.util.addProcessingStep("MultiscaleGradientCorrection MARS filter" + (mgcSetup.marsFilters.length == 1 ? " " : "s ") +
                                  mgcSetup.marsFilters.join(", ") + (mgcSetup.dual_narrowband ? ", dual narrowband mode" : ""));
}

runSpectrophotometricFluxCalibration(win, mgcSetup = null)
{
      var node = this.flowchart.flowchartOperation("SpectrophotometricFluxCalibration");

      if (this.global.get_flowchart_data) {
            return;
      }

      if (mgcSetup == null) {
            mgcSetup = this.getMGCSetup(win);
      }

      var P = new SpectrophotometricFluxCalibration;
      P.narrowbandMode = mgcSetup.narrowband;
      P.grayFilterTrCurve = "300,0,380,0,400,1,500,1,675,1,710,0,800,0";
      P.grayFilterName = "Astronomik UV-IR Block L-2";
      this.setSpectrophotometricFilterCurves(P, win);
      var wl = mgcSetup.wavelengths;
      P.grayFilterWavelength = wl[0];
      P.grayFilterBandwidth = 3.0;
      P.redFilterWavelength = wl.length == 3 ? wl[0] : 656.3;
      P.redFilterBandwidth = 3.0;
      P.greenFilterWavelength = wl.length == 3 ? wl[1] : 500.7;
      P.greenFilterBandwidth = 3.0;
      P.blueFilterWavelength = wl.length == 3 ? wl[2] : 500.7;
      P.blueFilterBandwidth = 3.0;
      P.broadbandIntegrationStepSize = 0.50;
      P.narrowbandIntegrationSteps = 10;
      P.rejectionLimit = 0.30;
      // catalogId not set: the process default uses the most recent installed Gaia /SP release (DR4/SP, else DR3/SP)
      P.minMagnitude = 0.00;
      P.limitMagnitude = 12.00;
      P.autoLimitMagnitude = true;
      P.psfStructureLayers = 5;
      P.saturationThreshold = 0.75;
      P.saturationRelative = true;
      P.saturationShrinkFactor = 0.10;
      P.psfNoiseLayers = 1;
      P.psfHotPixelFilterRadius = 1;
      P.psfNoiseReductionFilterRadius = 0;
      P.psfMinStructureSize = 0;
      P.psfMinSNR = 40.00;
      P.psfAllowClusteredSources = false;
      P.psfType = SpectrophotometricFluxCalibration.PSFType_Auto;
      P.psfGrowth = 1.75;
      P.psfMaxStars = 24576;
      P.psfSearchTolerance = 4.00;
      P.psfChannelSearchTolerance = 2.00;
      P.generateGraphs = false;
      P.generateStarMaps = false;
      P.generateTextFiles = false;
      P.outputDirectory = "";

      console.writeln("SpectrophotometricFluxCalibration on " + win.mainView.id +
                      (P.narrowbandMode ? ", narrowband mode, wavelength" + (wl.length == 1 ? " " : "s ") + wl.join(", ") : ""));
      
      try {
            var succp = P.executeOn(win.mainView, false);
            if (!succp) {
                  this.util.addCriticalStatus("SpectrophotometricFluxCalibration failed on " + win.mainView.id);
            }
      } catch (e) {
            this.util.addCriticalStatus("SpectrophotometricFluxCalibration failed with error: " + e + ", image " + win.mainView.id);
            var succp = false;
      }

      if (succp) {
            console.writeln("SpectrophotometricFluxCalibration completed successfully on " + win.mainView.id);
      }

      this.printAndSaveProcessValues(P, "", win.mainView.id);
      this.engine_end_process(node, win, "SpectrophotometricFluxCalibration");
}

// Print the scale factors MultiscaleGradientCorrection used for each channel.
// channelData is a read-only table with columns filterId, referenceFluxScaleFactor,
// targetFluxScaleFactor, referenceFWHM, coefficient, scaleFactor, correlation, automatic.
printMultiscaleGradientCorrectionChannelData(P)
{
      try {
            // Every read of a table parameter builds a new array, so read it once
            var channelData = P.channelData;
            if (channelData == undefined || channelData == null) {
                  return;
            }
            var fmt = (v) => (typeof v == "number" ? v.toFixed(4) : String(v));
            for (var i = 0; i < channelData.length; i++) {
                  var row = channelData[i];
                  if (row.length < 8) {
                        console.writeln("MultiscaleGradientCorrection channel data: " + row.join(", "));
                        continue;
                  }
                  // Correlation is computed only for automatic scale factors
                  this.util.addProcessingStep("MultiscaleGradientCorrection channel " + row[0] +
                        ": scale factor " + fmt(row[5]) +
                        (row[7] ? " (automatic, correlation " + fmt(row[6]) + ")" : "") +
                        ", coefficient " + fmt(row[4]));
            }
      } catch (e) {
            // channelData is not available in older versions
            console.writeln("MultiscaleGradientCorrection channel data not available: " + e);
      }
}

// Execute MultiscaleGradientCorrection, retry with manual scale factors if automatic ones fail
// and retry_manual is true.
executeMultiscaleGradientCorrection(P, win, retry_manual = true)
{
      var succp = P.executeOn(win.mainView, false);

      if (!succp && P.autoScaleFactors && retry_manual) {
            // Automatic scale factors fail if a channel factor is outside [0.1,10],
            // for example with narrowband data and broadband MARS reference.
            // Retry with manual scale factors before giving up.
            this.util.addProcessingStep("MultiscaleGradientCorrection failed with automatic scale factors, retrying with scale factor " + this.par.mgc_scale_factor.val);
            P.autoScaleFactors = false;
            succp = P.executeOn(win.mainView, false);
      }
      return succp;
}

runMultiscaleGradientCorrectionProcess(win, mgcSetup = null)
{
      console.writeln("MultiscaleGradientCorrection using scale " + this.par.mgc_scale.val);

      var node = this.flowchart.flowchartOperation("MultiscaleGradientCorrection");

      if (this.global.get_flowchart_data) {
            return true;
      }
      
      var P = new MultiscaleGradientCorrection;
      // Get MARS database location
      P.command = "set-default-database-files";
      P.executeGlobal();

      // Set other parameters
      P.command = "";
      P.useMARSDatabase = true;
      if (mgcSetup == null) {
            mgcSetup = this.getMGCSetup(win);
      }
      this.setMGCMARSFilters(P, mgcSetup);
      if (mgcSetup.dual_narrowband) {
            // Gradient models are computed on channels cleaned of the other emission line
            P.dualNarrowbandMode = true;
      }
      P.referenceImageId = "";
      P.gradientScale = parseInt(this.par.mgc_scale.val);
      P.structureSeparation = this.par.mgc_structure_separation.val;
      P.modelSmoothness = 1.00;
      P.minFieldRatio = 0.017;
      P.maxFieldRatio = 0.167;
      P.enforceFieldLimits = true;
      P.scaleFactorRK = this.par.mgc_scale_factor.val;
      P.scaleFactorG = this.par.mgc_scale_factor.val;
      P.scaleFactorB = this.par.mgc_scale_factor.val;
      P.autoScaleFactors = this.par.mgc_auto_scale_factors.val;
      P.edgeCorrection = this.par.mgc_edge_correction.val;
      P.edgeAggressiveness = this.par.mgc_edge_aggressiveness.val;
      P.allowMARSMosaics = this.par.mgc_allow_mars_mosaics.val;
      P.showGradientModel = this.par.GC_output_background_model.val;

      if (this.par.debug.val) {
            this.util.copyWindowEx(win, win.mainView.id + "_MGC_before", true);
      }

      // With SII the likely reason for a failure is missing SII MARS data, so the
      // retry with manual scale factors is done only after the retry with Ha
      var has_sii = mgcSetup.marsFilters.indexOf("SII") != -1;
      var succp = this.executeMultiscaleGradientCorrection(P, win, !has_sii);

      if (!succp && has_sii) {
            // MARS databases may have no SII data, retry using the nearest line Ha
            mgcSetup.marsFilters = mgcSetup.marsFilters.map((f) => (f == "SII" ? "Ha" : f));
            this.util.addProcessingStep("MultiscaleGradientCorrection failed with SII MARS filter, retrying with Ha");
            this.setMGCMARSFilters(P, mgcSetup);
            P.autoScaleFactors = this.par.mgc_auto_scale_factors.val;
            succp = this.executeMultiscaleGradientCorrection(P, win);
      }

      if (!succp) {
            console.criticalln("MultiscaleGradientCorrection failed");
      } else {
            this.printMultiscaleGradientCorrectionChannelData(P);
            if (this.par.debug.val) {
                  this.util.copyWindowEx(win, win.mainView.id + "_MGC_after", true);
            }
      }
      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(win.mainView.id), win.mainView.id);
      this.engine_end_process(node, win, "MultiscaleGradientCorrection");

      return succp;
}

runMultiscaleGradientCorrection(win, replaceTarget, postfix, from_lights)
{
      if (from_lights) {
            this.util.throwFatalError("MultiscaleGradientCorrection not supported for all lights files");
      }
      if (replaceTarget) {
            this.util.addProcessingStepAndStatusInfo("Run MultiscaleGradientCorrection on image " + win.mainView.id);
            var GC_id = win.mainView.id;
      } else {
            var GC_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(win.mainView.id, ["_map", "_combined"], postfix));
            this.util.addProcessingStepAndStatusInfo("Run MultiscaleGradientCorrection from image " + win.mainView.id + ", target image " + GC_id);
            win = this.util.copyWindowEx(win, GC_id, true);
      }


      if (!this.imageSolver.imageIsAlreadySolved(win)) {
            // Copy solution from an already solved image, then BlurXTerminator
            // and ImageSolver below are not needed
            this.imageSolver.copySolutionFromSolvedImage(win);
      }
      if (!this.imageSolver.imageIsAlreadySolved(win)) {
#ifdef AUTOINTEGRATE_STANDALONE
            this.util.throwFatalError("Image " + win.mainView.id + " is not plate solved. Please run PlateSolveProcess first.");
#endif
            /* If BlurXTerminator is available, we run it first in correct only mode.
             * Then we run SpectrophotometricFluxCalibration. Actual MultiscaleGradientCorrection
             * is run as the last step.
             */
            if (this.par.use_blurxterminator.val) {
                  this.runBlurXTerminator(win, true);      
            }
            this.imageSolver.runImageSolver(win.mainView.id);
      }
      // Flux calibration and gradient correction must use the same filters
      var mgcSetup = this.global.get_flowchart_data ? null : this.getMGCSetup(win);
      this.runSpectrophotometricFluxCalibration(win, mgcSetup);
      if (this.runMultiscaleGradientCorrectionProcess(win, mgcSetup)) {
            return GC_id;
      } else {
            if (!replaceTarget) {
                  if (this.imageSolver.solved_imageId == win.mainView.id) {
                        console.writeln("Set solved image as null");
                        this.imageSolver.solved_imageId = null;
                  }
                  console.criticalln("MultiscaleGradientCorrection failed on image " + win.mainView.id + ", closing window");
                  win.forceClose();
            }
            return null;
      }
}

getGradientCorrectionName()
{
      if (this.par.use_abe.val) {
            return "AutomaticBackgroundExtractor";
      } else if (this.par.use_dbe.val) {
            return "DynamicBackgroundExtraction";
      } else if (this.par.use_multiscalegradientcorrection.val) {
            return "MultiscaleGradientCorrection";
      } else {
            return "GradientCorrection";
      }
}

// Get the default gradient correction method
// If skip_mgc is true, then MultiscaleGradientCorrection is not returned
// as the default method.
// This is used when MultiscaleGradientCorrection fails and we want to try
// some other gradient correction method.
// Note that the order of checking is important so we can return the correct
// default method if multiple methods are checked.
getDefaultGradientCorrectionMethod(skip_mgc = false)
{
      if (this.par.use_multiscalegradientcorrection.val && !skip_mgc) {
            return "MultiscaleGradientCorrection";
      } else if (this.par.use_abe.val) {
            return "ABE";
      } else if (this.par.use_dbe.val) {
            return "DBE";
      } else {
            return "GradientCorrection";
      }
}

runGradientCorrectionEx(win, replaceTarget, postfix, from_lights, gc_method = 'Auto')
{
      if (gc_method == 'Auto') {
            gc_method = this.getDefaultGradientCorrectionMethod();
      }
      if (gc_method == 'ABE') {
            var GC_id = this.runABEex(win, replaceTarget, postfix, from_lights);
      } else if (gc_method == 'DBE') {
            var GC_id = this.runDBE(win, replaceTarget, postfix, from_lights);
      } else if (gc_method == 'MultiscaleGradientCorrection') {
            var GC_id = this.runMultiscaleGradientCorrection(win, replaceTarget, postfix, from_lights);
            if (GC_id == null) {
                  // MultiscaleGradientCorrection failed, try some other gradient correct.
                  // Since the full sky area is not available for MultiscaleGradientCorrection,
                  // we can try some other gradient correction method.
                  // We recurse back to this with a specific method to try.
                  gc_method = this.getDefaultGradientCorrectionMethod(true);
                  this.util.addCriticalStatus("MultiscaleGradientCorrection failed on image " + win.mainView.id + ", using " + gc_method);
                  var GC_id = this.runGradientCorrectionEx(win, replaceTarget, postfix, from_lights, gc_method);
            }
      } else {
            var GC_id = this.runGCProcess(win, replaceTarget, postfix, from_lights);
      }
      return GC_id;
}

runGradientCorrection(win, replaceTarget, gc_method = 'Auto')
{
      return this.runGradientCorrectionEx(win, replaceTarget, "_processed", false, gc_method);
}

// Run gradient correction and rename windows so that the final result has the same id
runGradientCorrectionBeforeChannelCombination(id)
{
      if (id == null) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("No image for gradient correction, maybe some previous step like star alignment failed");
      }
      var id_win = ImageWindow.windowById(id);
      this.runGradientCorrectionEx(id_win, true, "", false);
      return id;
}

/* this.applyAutoSTF routine is from PixInsight scripts.
 *
 */
applyAutoSTF(view, shadowsClipping, targetBackground, rgbLinked, silent)
{
   if (!silent) {
       console.writeln("  Apply AutoSTF on " + view.id);
   }
   var stf = new ScreenTransferFunction;

   var n = view.image.isColor ? 3 : 1;

   var median = view.computeOrFetchProperty("Median");

   var mad = view.computeOrFetchProperty("MAD");
   mad.mul(1.4826); // coherent with a normal distribution

   if (!silent) {
      console.writeln("  RgbLinked " + rgbLinked);
   }

   if (rgbLinked)
   {
      /*
       * Try to find how many channels look as channels of an inverted image.
       * We know a channel has been inverted because the main histogram peak is
       * located over the right-hand half of the histogram. Seems simplistic
       * but this is consistent with astronomical images.
       */
      var invertedChannels = 0;
      for (var c = 0; c < n; ++c)
         if (median.at(c) > 0.5)
            ++invertedChannels;

      if (invertedChannels < n)
      {
         /*
          * Noninverted image
          */
         var c0 = 0, m = 0;
         for (var c = 0; c < n; ++c)
         {
            if (1 + mad.at(c) != 1)
               c0 += median.at(c) + shadowsClipping * mad.at(c);
            m  += median.at(c);
         }
         c0 = Math.range(c0/n, 0.0, 1.0);
         m = Math.mtf(targetBackground, m/n - c0);

         stf.STF = [ // c0, c1, m, r0, r1
                     [c0, 1, m, 0, 1],
                     [c0, 1, m, 0, 1],
                     [c0, 1, m, 0, 1],
                     [0, 1, 0.5, 0, 1] ];
      }
      else
      {
         /*
          * Inverted image
          */
         var c1 = 0, m = 0;
         for (var c = 0; c < n; ++c)
         {
            m  += median.at(c);
            if (1 + mad.at(c) != 1)
               c1 += median.at(c) - shadowsClipping * mad.at(c);
            else
               c1 += 1;
         }
         c1 = Math.range(c1/n, 0.0, 1.0);
         m = Math.mtf(c1 - m/n, targetBackground);

         stf.STF = [ // c0, c1, m, r0, r1
                     [0, c1, m, 0, 1],
                     [0, c1, m, 0, 1],
                     [0, c1, m, 0, 1],
                     [0, 1, 0.5, 0, 1] ];
      }
   }
   else
   {
      /*
       * Unlinked RGB channels: Compute automatic stretch functions for
       * individual RGB channels separately.
       */
      var A = [ // c0, c1, m, r0, r1
               [0, 1, 0.5, 0, 1],
               [0, 1, 0.5, 0, 1],
               [0, 1, 0.5, 0, 1],
               [0, 1, 0.5, 0, 1] ];

      for (var c = 0; c < n; ++c)
      {
         if (median.at(c) < 0.5)
         {
            /*
             * Noninverted channel
             */
            var c0 = (1 + mad.at(c) != 1) ? Math.range(median.at(c) + shadowsClipping * mad.at(c), 0.0, 1.0) : 0.0;
            var m  = Math.mtf(targetBackground, median.at(c) - c0);
            A[c] = [c0, 1, m, 0, 1];
         }
         else
         {
            /*
             * Inverted channel
             */
            var c1 = (1 + mad.at(c) != 1) ? Math.range(median.at(c) - shadowsClipping * mad.at(c), 0.0, 1.0) : 1.0;
            var m  = Math.mtf(c1 - median.at(c), targetBackground);
            A[c] = [0, c1, m, 0, 1];
         }
      }

      stf.STF = A;
   }

   if (!silent) {
      console.writeln("<end><cbr/><br/><b>", view.fullId, "</b>:");
      for (var c = 0; c < n; ++c)
      {
            console.writeln("channel #", c);
            console.writeln(format("c0 = %.6f", stf.STF[c][0]));
            console.writeln(format("m  = %.6f", stf.STF[c][2]));
            console.writeln(format("c1 = %.6f", stf.STF[c][1]));
      }
   }
   view.beginProcess(UndoFlag.NoSwapFile);

   stf.executeOn(view);

   view.endProcess();

   this.engine_end_process(null);

   if (!silent) {
      console.writeln("<end><cbr/><br/>");
   }
}

/* this.applySTF routine is from PixInsight scripts.
 */
applySTF(imgView, stf, iscolor, save_process = false)
{
      console.writeln("  Apply STF on " + imgView.id);
      var HT = new HistogramTransformation;

      if (iscolor) {
            HT.H = [	// shadows, midtones, highlights, rescale0, rescale1
                        [stf[0][1], stf[0][0], stf[0][2], stf[0][3], stf[0][4]],    // red
                        [stf[1][1], stf[1][0], stf[1][2], stf[1][3], stf[1][4]],    // green
                        [stf[2][1], stf[2][0], stf[2][2], stf[2][3], stf[2][4]],    // blue
                        [ 0, 0.5, 1, 0, 1]
                  ];
      } else {
            HT.H = [
                        [ 0, 0.5, 1, 0, 1],
                        [ 0, 0.5, 1, 0, 1],
                        [ 0, 0.5, 1, 0, 1],
                        [stf[0][1], stf[0][0], stf[0][2], stf[0][3], stf[0][4]]     // luminance
                  ];
      }

      imgView.beginProcess(UndoFlag.NoSwapFile);

      HT.executeOn(imgView, false);

      imgView.endProcess();

      if (save_process) {
            this.printAndSaveProcessValues(HT, "autostf_" + this.findChannelFromNameIf(imgView.id), imgView.id);
      }     
      this.engine_end_process(null);
}

getRgbLinked(win, iscolor)
{
      if (this.par.STF_linking.val == 'Linked') {
            console.writeln("RGB channels linked selected by user");
            return true;  
      } else if (this.par.STF_linking.val == 'Unlinked') {
            console.writeln("RGB channels unlinked selected by user");
            return false;  
      } else {
            // auto, use default
            var rgbLinked;
            if (this.process_narrowband) {
                  let linear_fit_done = this.util.findKeywordName(win, "AutoLinearfit");
                  let nb_normalization_done = this.util.findKeywordName(win, "AutoNBNormalization");
                  let spcc_color_calibration_done = this.util.findKeywordName(win, "AutoSPCC");
                  if (linear_fit_done) {
                        console.writeln("Narrowband and linear fit done, use RGB channels linked");
                        rgbLinked = true;
                  } else if (nb_normalization_done) {
                        console.writeln("Narrowband and narrowband normalization done, use RGB channels linked");
                        rgbLinked = true;
                  } else if (spcc_color_calibration_done && this.H_in_R_channel) {
                        console.writeln("Narrowband, SPCC and H mapped into red channel, use RGB channels linked");
                        rgbLinked = true;
                  } else {
                        console.writeln("Default narrowband, use RGB channels unlinked");
                        rgbLinked = false;
                  }
            } else if (this.is_color_files && iscolor) {
                  // We have color/OSC images and a color file, we use unlinked stretch
                  // to get rid of possible color cast
                  console.writeln("Color file, use RGB channels unlinked");
                  rgbLinked = false;
            } else {
                  // Assume color calibration has balanced the channels, use linked stretch
                  console.writeln("Use default RGB channels linked");
                  rgbLinked = true;
            }
            return rgbLinked;
      }
}

runAutoSTFex(GC_win, iscolor, targetBackground, silent, rgbLinked, save_process = false, shadowsClipping = null)
{
      if (shadowsClipping == null) {
            shadowsClipping = this.global.DEFAULT_AUTOSTRETCH_SCLIP;
      }
      if (!silent) {
            this.util.addProcessingStep("Run histogram transform on " + GC_win.mainView.id + " based on autostretch, targetBackground " + targetBackground +
                                        ", shadowsClipping " + shadowsClipping);
      }

      /* Apply autostretch on image */
      if (rgbLinked == null) {
            // null means undefined, use default
            rgbLinked = this.getRgbLinked(GC_win, iscolor);
      }
      this.applyAutoSTF(GC_win.mainView,
                  shadowsClipping,
                  targetBackground,
                  rgbLinked,
                  silent);
      var stf_to_use = GC_win.mainView.stf;

      /* Run histogram transfer based on autostretch */
      this.applySTF(GC_win.mainView, stf_to_use, iscolor, save_process);

      /* Undo autostretch */
      if (!silent) {
            console.writeln("  Undo STF on " + GC_win.mainView.id);
      }
      var stf = new ScreenTransferFunction;

      GC_win.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (!silent) {
            console.writeln(" Execute autostretch on " + GC_win.mainView.id);
      }
      stf.executeOn(GC_win.mainView);

      GC_win.mainView.endProcess();

      this.engine_end_process(null);
}

autoStretch(imgWin, silent = true)
{
      this.runAutoSTFex(
            imgWin, 
            imgWin.mainView.image.isColor, 
            this.global.DEFAULT_AUTOSTRETCH_TBGND, 
            silent, 
            null);     // rgbLinked, null = use default
}

runHistogramTransformAutoSTF(GC_win, iscolor, targetBackground, shadowsClipping)
{
      return this.runAutoSTFex(
                  GC_win,
                  iscolor,
                  targetBackground,
                  false,      // silent
                  null,       // rgbLinked, null = use default
                  true,       // save_process
                  shadowsClipping);
}

runHistogramTransformMultiscaleAdaptiveStretch(GC_win, image_stretching, roi)
{
      console.writeln("Execute MultiscaleAdaptiveStretch on " + GC_win.mainView.id);

      try {
            var P = new MultiscaleAdaptiveStretch;
      } catch (e) {
            this.util.throwFatalError("MultiscaleAdaptiveStretch not available");
      }

      P.aggressiveness = this.par.MAS_aggressiveness.val;
      P.targetBackground = this.par.MAS_targetBackground.val;
      P.dynamicRangeCompression = this.par.MAS_dynamicRangeCompression.val;
      P.contrastRecovery = this.par.MAS_contrastRecovery.val;
      P.scaleSeparation = parseInt(this.par.MAS_scaleSeparation.val);
      P.contrastRecoveryIntensity = this.par.MAS_contrastRecoveryIntensity.val;
      P.previewLargeScale = false;
      P.saturationEnabled = this.par.MAS_colorSaturation.val;
      P.saturationAmount = this.par.MAS_colorSaturation_amount.val;
      P.saturationBoost = this.par.MAS_colorSaturation_boost.val;
      P.saturationLightnessMask = this.par.MAS_colorSaturation_lightness.val;

      if (roi != null) {
            P.backgroundROIEnabled = true;
            P.backgroundROIX0 = roi.x0;
            P.backgroundROIY0 = roi.y0;
            P.backgroundROIWidth = roi.x1 - roi.x0;
            P.backgroundROIHeight = roi.y1 - roi.y0;
      } else {
            P.backgroundROIEnabled = false;
      }

      GC_win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(GC_win.mainView);
      GC_win.mainView.endProcess();

      this.printAndSaveProcessValues(P, "MultiscaleAdaptiveStretch", GC_win.mainView.id);
      this.engine_end_process(null);

      return GC_win;
}

histogramPrestretch(GC_win, target_val)
{
      console.writeln("Execute prestretch using HistogramTransformation on " + GC_win.mainView.id);
      this.adjustHistogram(GC_win, target_val);
      return GC_win;
}

runHistogramTransformMaskedStretch(GC_win, image_stretching, histogram_prestretch)
{
      this.util.addProcessingStepAndStatusInfo("Run histogram transform on " + GC_win.mainView.id + " using " + image_stretching);
      
      if (histogram_prestretch) {
            GC_win = this.histogramPrestretch(GC_win, this.par.MaskedStretch_prestretch_target.val);
      }

      var P = new MaskedStretch;
      P.targetBackground = this.par.MaskedStretch_targetBackground.val;

      GC_win.mainView.beginProcess(UndoFlag.NoSwapFile);

      console.writeln("Execute MaskedStretch on " + GC_win.mainView.id);
      P.executeOn(GC_win.mainView);

      GC_win.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(GC_win.mainView.id), GC_win.mainView.id);
      this.engine_end_process(null);

      return GC_win;
}

runHistogramTransformVeraLuxHMS(GC_win, image_stretching)
{
      this.util.addProcessingStepAndStatusInfo("Run histogram transform using VeraLuxHMS on " + GC_win.mainView.id + " using " + image_stretching);

      // Set parameters
      if (this.par.veralux_sensor_profile.val != 'Default') {
            this.veralux.parameters.sensorProfile = this.par.veralux_sensor_profile.val;
      } else {
            this.veralux.parameters.sensorProfile = this.veralux.parameters.DEFAULT_PROFILE;
      }
      this.veralux.parameters.processingMode = this.par.veralux_processing_mode.val;
      this.veralux.parameters.targetBg = this.par.veralux_target_bg.val;
      this.veralux.parameters.useAdaptiveAnchor = this.par.veralux_adaptive_anchor.val;
      this.veralux.parameters.useAutoD = this.par.veralux_auto_calc_D.val;
      this.veralux.parameters.logD = this.par.veralux_D_value.val;
      this.veralux.parameters.protectB = this.par.veralux_b_value.val;
      this.veralux.parameters.convergencePower = this.par.veralux_convergence_power.val;
      this.veralux.parameters.colorStrategy = this.par.veralux_color_strategy.val;
      this.veralux.parameters.colorGrip = this.par.veralux_color_grip.val;
      this.veralux.parameters.shadowConvergence = this.par.veralux_shadow_convergence.val;

      this.veralux.executeVeraLux(GC_win, this.global, this.util);

      return GC_win;
}

runHistogramTransformArcsinhStretch(GC_win, image_stretching, histogram_poststretch)
{
      this.util.addProcessingStepAndStatusInfo("Run histogram transform on " + GC_win.mainView.id + " using " + image_stretching);

      var stretch = Math.pow(this.par.Arcsinh_stretch_factor.val, 1/this.par.Arcsinh_iterations.val);

      console.writeln("Execute ArcsinhStretch on " + GC_win.mainView.id);

      for (var i = 0; i < this.par.Arcsinh_iterations.val; i++) {

            var P = new ArcsinhStretch;
            P.stretch = stretch;
            P.blackPoint = this.findSymmetryPoint(GC_win, this.par.Arcsinh_black_point.val);
            if (P.blackPoint > 0.20) {
                  P.blackPoint = 0.20;
            }
            P.protectHighlights = false;  // setting to true does not work well

            GC_win.mainView.beginProcess(UndoFlag.NoSwapFile);

            P.executeOn(GC_win.mainView);

            GC_win.mainView.endProcess();

            this.printAndSaveProcessValues(P, this.findChannelFromNameIf(GC_win.mainView.id), GC_win.mainView.id);
            this.engine_end_process(null);
            this.util.runGarbageCollection();

            var peak_val = this.findHistogramPeak(GC_win).normalizedPeakCol;
            console.writeln("Iteration " + i + ", stretch " + stretch + ", black point " + P.blackPoint + ", current peak at " + peak_val);
      }
      if (histogram_poststretch) {
            console.writeln("Execute Histogram stretch on " + GC_win.mainView.id);
            GC_win = this.stretchHistogramTransformIterations(GC_win, GC_win.mainView.image.isColor, 'Histogram stretch', this.par.histogram_stretch_target.val, null);
      }
      return GC_win;
}

/*
stretchHistogramTransformChannel(GC_win, image_stretching, target_value, degree, channel)
{
      var res = { 
            win: GC_win, 
            iteration_number: 1, 
            completed: false, 
            skipped: 0,
            maxskipped: 3,
            clipCount: 0,
            target_value: target_value,
            forward: true,
            degree: degree
      };

      var window_updated = this.stretchHistogramTransformIterationStep(res, image_stretching, channel);
      if (window_updated) {
            this.guiUpdatePreviewWin(res.win);
      }
      this.engine_end_process(null);
      this.util.runGarbageCollection();
      return res.win;
}
*/

stretchHistogramTransformIterationsChannel(GC_win, image_stretching, target_value, channel, degree, copy_window, maxiterations=30)
{
      var res = { 
            win: GC_win, 
            iteration_number: 0, 
            completed: false, 
            skipped: 0,
            maxskipped: 3,
            clipCount: 0,
            target_value: target_value,
            forward: true,
            degree: degree,
            copy_window: copy_window
      };

      var degree_update_count = 0;
      for (var i = 0; i < maxiterations; i++) {
            res.iteration_number = i + 1;
            var window_updated = this.stretchHistogramTransformIterationStep(res, image_stretching, channel);
            if (window_updated) {
                  if (i > 0 && i % 5 == 0) {
                        this.guiUpdatePreviewWin(res.win);
                  }
            } else {
                  degree_update_count++;
                  if (degree_update_count > 10) {
                        console.writeln("Reached max degree change, stop iterations");
                        res.completed = true;
                  }
                  if (image_stretching == 'Histogram stretch') {
                  } else if (image_stretching == 'Logarithmic stretch') {
                        res.degree = degree + (2 * degree_update_count);
                        res.skipped = 0;  // Reset skip counter
                  } else if (image_stretching == 'Square root stretch') {
                        res.degree = degree + 0.1 * degree_update_count;
                        res.skipped = 0;  // Reset skip counter
                  } else if (image_stretching == 'Shadow stretch') {
                        res.degree = degree - 0.1 * degree_update_count;
                        res.skipped = 0;  // Reset skip counter
                  } else if (image_stretching == 'Highlight stretch') {
                        res.degree = degree - 0.1 * degree_update_count;
                        res.skipped = 0;  // Reset skip counter
                  } else {
                        this.util.throwFatalError("Unknown image stretching " + image_stretching);
                  }
            }
            this.engine_end_process(null);
            this.util.runGarbageCollection();
            if (res.completed) {
                  break;
            }
      }

      if (i == maxiterations) {
            console.writeln("Reached max iterations, stop iterations");
      }

      // Do final step to get histogram to the required position
      this.adjustHistogram(res.win, target_value, channel);

      this.guiUpdatePreviewWin(res.win);
      return res.win;
}

stretchHistogramTransformIterations(GC_win, iscolor, image_stretching, target_val, rgbLinked)
{
      this.util.addProcessingStepAndStatusInfo("Run " + image_stretching + " on " + GC_win.mainView.id + " using iterations");

      if (rgbLinked == null) {
            if (GC_win.mainView.image.isColor) {
                  rgbLinked = this.getRgbLinked(GC_win, iscolor);
            } else {
                  rgbLinked = true;
            }
      }
      console.writeln("RGB channels linked " + rgbLinked);

      if (target_val == null) {
            target_val = this.par.histogram_stretch_target.val;
      }
      console.writeln("Target value " + target_val);

      if (rgbLinked) {
            console.writeln("Channel: " + this.channelText(-1));
            return this.stretchHistogramTransformIterationsChannel(GC_win, image_stretching, target_val, null, null, false);
      } else {
            for (var i = 0; i < 3; i++) {
                  console.writeln("Channel: " + this.channelText(i));
                  GC_win = this.stretchHistogramTransformIterationsChannel(GC_win, image_stretching, target_val, i, null, false);
                  this.util.runGarbageCollection();
            }
            return GC_win;
      }
}

stretchFunctionIterations(GC_win, iscolor, image_stretching, stretch_target_val, degree)
{
      var debug = this.par.debug.val;

      if (0) {
            if (!GC_win.mainView.image.isColor) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Stretch " + image_stretching + " only works on color images");
            }
            if (!iscolor) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Stretch " + image_stretching + " only works on color images");
            }
      }
      if (1) {
            // For now, always use linked stretch
            rgbLinked = true;
      } else {
            if (GC_win.mainView.image.isColor) {
                  var rgbLinked = this.getRgbLinked(GC_win, iscolor);
            } else {
                  var rgbLinked = true;
            }
      }
      this.util.addProcessingStepAndStatusInfo("Run " + image_stretching + " on " + GC_win.mainView.id + " using iterations");

      // Run the stretch on the image
      if (rgbLinked) {
            console.writeln("Channel: " + this.channelText(-1));
            GC_win = this.stretchHistogramTransformIterationsChannel(GC_win, image_stretching, stretch_target_val, null, degree, true);
            if (debug) {
                  this.util.copyWindowEx(GC_win, this.util.mapBadWindowNameChars(image_stretching + "_linked_final_debug"), true);
            }
      
      } else {
            this.R_id = this.extractRGBchannel(GC_win.mainView.id, 'R');
            console.writeln("Channel: R");
            var R_win = this.stretchHistogramTransformIterationsChannel(this.util.findWindow(this.R_id), image_stretching, stretch_target_val, 0, degree, true);

            this.G_id = this.extractRGBchannel(GC_win.mainView.id, 'G');
            console.writeln("Channel: G");
            var G_win = this.stretchHistogramTransformIterationsChannel(this.util.findWindow(this.G_id), image_stretching, stretch_target_val, 0, degree, true);

            this.B_id = this.extractRGBchannel(GC_win.mainView.id, 'B');
            console.writeln("Channel: B");
            var B_win = this.stretchHistogramTransformIterationsChannel(this.util.findWindow(this.B_id), image_stretching, stretch_target_val, 0, degree, true);

           this.runPixelMathRGBMapping(null, GC_win, this.R_id, this.G_id, this.B_id);

            this.util.closeOneWindowById(this.R_id);
            this.util.closeOneWindowById(this.G_id);
            this.util.closeOneWindowById(this.B_id);
            this.util.closeOneWindowById(R_win.mainView.id);
            this.util.closeOneWindowById(G_win.mainView.id);
            this.util.closeOneWindowById(B_win.mainView.id);

            this.util.runGarbageCollection();
            if (debug) {
                  this.util.copyWindowEx(GC_win, this.util.mapBadWindowNameChars(image_stretching + "_unlinked_final_debug"), true);
            }
      }
      return GC_win;
}

// Possible options for computeOrFetchProperty:
// Mean, Modulus, SumOfSquares, Median, Variance, StdDev, AvgDev, MAD, BWMV, PBMV, Sn, Qn, Minimum, MinimumPos, Maximum, MaximumPos, Histogram16, Histogram20​
printImageStatistics(win, channel = -1)
{
      var view = win.mainView;
      if (channel >= 0) {
            var med = view.computeOrFetchProperty("Median").at(channel);
            var mean = view.computeOrFetchProperty("Mean").at(channel);
            var stdDev = view.computeOrFetchProperty("StdDev").at(channel);
            var MAD = view.computeOrFetchProperty("MAD").at(channel);
            var min = view.computeOrFetchProperty("Minimum").at(channel);
            var max = view.computeOrFetchProperty("Maximum").at(channel);
      } else {
            var med = win.mainView.image.median();
            var mean = win.mainView.image.mean();
            var MAD = win.mainView.image.MAD();
            var stdDev = win.mainView.image.stdDev();
            var min = win.mainView.image.minimum();
            var max = win.mainView.image.maximum();
      }
      console.writeln("Image statistics for " + view.id + ", channel " + this.channelText(channel));

      console.writeln(this.channelText(channel) + " Median " + med + 
                                             " Mean " + mean +
                                             " MAD " + MAD +
                                             " stdDev " + stdDev +
                                             " min " + min + 
                                             " max " + max);
}

calculateMTFParameter(source, target) 
{
      let tolerance = 0.00000001;
      let maxIterations = 100;
      let low = 0;
      let high = 1;
      let mid;
      let currentMedian = source;
      let iterations = 0;
    
      while (Math.abs(currentMedian - target) > tolerance && iterations < maxIterations) {
            mid = (low + high) / 2;
            if (this.par.debug.val) console.writeln("calculateMTFParameter, mid " + mid + ", low " + low + ", high " + high);
      
            currentMedian = Math.mtf(mid, source); 
            if (this.par.debug.val) console.writeln("calculateMTFParameter, currentMedian " + currentMedian + ", target " + target);
      
            if (currentMedian > target) {
                  low = mid;
            } else {
                  high = mid;
            }
      
            iterations++;
            if (this.par.debug.val) console.writeln("calculateMTFParameter, iterations " + iterations);
      }
    
      if (iterations >= maxIterations) {
            console.writeln("Maximum iterations reached. Could not achieve target median within tolerance.");
      }
    
      return mid;
}

adjustHistogram(win, target_value, channel = -1)
{
      if (channel == null || channel == undefined) {
            channel = -1;
      }
      console.writeln("adjustHistogram, " + this.channelText(channel) + ", target_value " + target_value);
      
      var midtones = [ 0.50000000, 0.50000000, 0.50000000, 0.50000000 ];

      if (channel >= 0) {
            var med = win.mainView.computeOrFetchProperty("Median").at(channel);
      } else {
            var med = win.mainView.image.median();
      }
      console.writeln("adjustHistogram, " + this.channelText(channel) + ", median " + med);

      var new_midtones = this.calculateMTFParameter(med, target_value);
      console.writeln("adjustHistogram, calculateMTFParameter, " + this.channelText(channel) + ", new midtones " + new_midtones);

      if (channel >= 0) {
            midtones[channel] = new_midtones;
      } else {
            midtones[3] = new_midtones;
      }

      var P = new HistogramTransformation;
      P.H = [ // c0, c1, m, r0, r1
            [0.00000000, midtones[0], 1.00000000, 0.00000000, 1.00000000],     // R
            [0.00000000, midtones[1], 1.00000000, 0.00000000, 1.00000000],     // G
            [0.00000000, midtones[2], 1.00000000, 0.00000000, 1.00000000],     // B
            [0.00000000, midtones[3], 1.00000000, 0.00000000, 1.00000000],     // L
            [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
      ];

      win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(win.mainView);
      win.mainView.endProcess();

      this.saveProcessValues(P, this.findChannelFromNameIf(win.mainView.id));
      this.engine_end_process(null);

      if (channel >= 0) {
            med = win.mainView.computeOrFetchProperty("Median").at(channel);
      } else {
            med = win.mainView.image.median();
      }
      console.writeln(this.channelText(channel) + " new median " + med);
}

histogramDirectStretch(win, image_stretching, iscolor, target_value)
{
      this.util.addProcessingStepAndStatusInfo("Run histogram transform on " + win.mainView.id + " using " + image_stretching + " with target value " + target_value);

      if (win.mainView.image.isColor) {
            var rgbLinked = this.getRgbLinked(win, iscolor);
      } else {
            var rgbLinked = true;
      }
      
      var midtones = [ 0.50000000, 0.50000000, 0.50000000, 0.50000000 ];

      if (rgbLinked) {
            var med = win.mainView.image.median();
            console.writeln("histogramDirectStretch, " + this.channelText(-1) + ", median " + med);
            var new_midtones = this.calculateMTFParameter(med, target_value);
            console.writeln("histogramDirectStretch, calculateMTFParameter, " + this.channelText(-1) + ", new midtones " + new_midtones);
            midtones[3] = new_midtones;
      } else {
            for (var i = 0; i < 3; i++) {
                  var med = win.mainView.computeOrFetchProperty("Median").at(i);
                  console.writeln("histogramDirectStretch, " + this.channelText(i) + ", median " + med);
                  var new_midtones = this.calculateMTFParameter(med, target_value);
                  console.writeln("histogramDirectStretch, calculateMTFParameter, " + this.channelText(i) + ", new midtones " + new_midtones);
                  midtones[i] = new_midtones;
            }
      }

      var P = new HistogramTransformation;
      P.H = [ // c0, c1, m, r0, r1
            [0.00000000, midtones[0], 1.00000000, 0.00000000, 1.00000000],     // R
            [0.00000000, midtones[1], 1.00000000, 0.00000000, 1.00000000],     // G
            [0.00000000, midtones[2], 1.00000000, 0.00000000, 1.00000000],     // B
            [0.00000000, midtones[3], 1.00000000, 0.00000000, 1.00000000],     // L
            [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
      ];

      win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(win.mainView);
      win.mainView.endProcess();

      this.saveProcessValues(P, "stretch");
      this.engine_end_process(null);

      if (rgbLinked) {
            var med = win.mainView.image.median();
            console.writeln("histogramDirectStretch, " + this.channelText(-1) + ", new median " + med);
      } else {
            for (var i = 0; i < 3; i++) {
                  var med = win.mainView.computeOrFetchProperty("Median").at(i);
                  console.writeln("histogramDirectStretch, " + this.channelText(i) + ", new median " + med);
            }
      }
}

stretchHistogramTransformAdjustShadows(new_win, channel, use_median)
{
      console.writeln("stretchHistogramTransformAdjustShadows");
      
      var shadows = [ 0.00000000, 0.00000000, 0.00000000, 0.00000000 ];

      var shadows_clip_value = 0;
      var adjust = this.getAdjustPoint(new_win, shadows_clip_value, channel);

      if (adjust.normalizedAdjustPoint == 0) {
            console.writeln("No shadows to adjust");
            return 0;
      }
      
      if (channel >= 0) {
            shadows[channel] = adjust.normalizedAdjustPoint;
      } else {
            shadows[3] = adjust.normalizedAdjustPoint;
      }
      console.writeln("stretchHistogramTransformAdjustShadows, " + this.channelText(channel) + ", shadows " + adjust.normalizedAdjustPoint);

      var P = new HistogramTransformation;
      P.H = [ // c0, c1, m, r0, r1
            [shadows[0], 0.50000000, 1.00000000, 0.00000000, 1.00000000],     // R
            [shadows[1], 0.50000000, 1.00000000, 0.00000000, 1.00000000],     // G
            [shadows[2], 0.50000000, 1.00000000, 0.00000000, 1.00000000],     // B
            [shadows[3], 0.50000000, 1.00000000, 0.00000000, 1.00000000],     // L
            [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
      ];
      new_win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(new_win.mainView);
      new_win.mainView.endProcess();

      this.printAndSaveProcessValues(P, "shadows_" + this.findChannelFromNameIf(new_win.mainView.id), new_win.mainView.id);

      this.engine_end_process(null);

      if (use_median) {
            if (channel >= 0) {
                  var current_value = new_win.mainView.computeOrFetchProperty("Median").at(channel);
            } else {
                  var current_value = new_win.mainView.image.median();
            }
            console.writeln(this.channelText(channel) + " median " + current_value);
      } else {
            var current_value = this.findHistogramPeak(new_win, channel).normalizedPeakCol;
            console.writeln(this.channelText(channel) + " peak " + current_value);
      }
      return adjust.adjustCount;
}

/* Experimenting with stretching, mostly just for fun and to understand
 * some functions and concepts.
 * Works pretty ok on some images with Crop to common area and zero shadow
 * clipping.
 */
stretchHistogramTransformIterationStep(res, image_stretching, channel)
{
      var copy_window = res.copy_window;
      var clipCount = 0;

      if (channel == null || channel == undefined || channel == -1) {
            channel = -1;
      } else if (channel >= 3) {
            this.util.throwFatalError("Invalid channel " + channel + " for stretchHistogramTransformIterationStep");
      }

      console.writeln(image_stretching + " on " + res.win.mainView.id + ", iteration " + res.iteration_number + ", channel " + this.channelText(channel));
      console.writeln("\n****************************************************************");
      console.writeln("*** start iteration " + res.iteration_number + ", " + this.channelText(channel));

      if (res.iteration_number == 1) {
            this.printImageStatistics(res.win, channel);
      }

      var target_value = res.target_value;
      var use_median = this.par.histogram_stretch_type.val == 'Median';

      if (copy_window) {
            var new_win = this.util.copyWindowEx(res.win, "autointegrate_temp_stretch", true);
      } else {
            var new_win = res.win;  // Update original window
      }

      if (res.iteration_number == 1) {
            clipCount = this.stretchHistogramTransformAdjustShadows(new_win, channel, use_median);
      }

      var midtones = [ 0.50000000, 0.50000000, 0.50000000, 0.50000000 ];

      if (use_median) {
            if (channel >= 0) {
                  var current_value = new_win.mainView.computeOrFetchProperty("Median").at(channel);
            } else {
                  var current_value = new_win.mainView.image.median();
            }
            console.writeln(this.channelText(channel) + " median " + current_value);
      } else {
            var current_value =this.findHistogramPeak(new_win, channel).normalizedPeakCol;
            console.writeln(this.channelText(channel) + " peak " + current_value);
      }

      if (current_value > target_value && res.iteration_number == 1) {
            res.forward = false;
      }

      if (!res.forward) {
            var new_midtones = Math.mtf(target_value, current_value);
            if (channel >= 0) {
                  midtones[channel] = new_midtones;
            } else {
                  midtones[3] = new_midtones;
            }
      } else {
            // Iterative method gives maybe a bit better shadows
            var adjust = target_value - current_value;
            var new_midtones = 0.50 - adjust;
            if (channel >= 0) {
                  midtones[channel] = new_midtones;
            } else {
                  midtones[3] = new_midtones;
            }
      }

      console.writeln("New midtones " + new_midtones);

      if (image_stretching == 'Histogram stretch') {
            if (1) {
                  // Using HistogramTransformation
                  var P = new HistogramTransformation;
                  P.H = [ // c0, c1, m, r0, r1
                        [0.00000000, midtones[0], 1.00000000, 0.00000000, 1.00000000],     // R
                        [0.00000000, midtones[1], 1.00000000, 0.00000000, 1.00000000],     // G
                        [0.00000000, midtones[2], 1.00000000, 0.00000000, 1.00000000],     // B
                        [0.00000000, midtones[3], 1.00000000, 0.00000000, 1.00000000],     // L
                        [0.00000000, 0.50000000, 1.00000000, 0.00000000, 1.00000000]
                  ];
                  new_win.mainView.beginProcess(UndoFlag.NoSwapFile);
                  P.executeOn(new_win.mainView);
                  new_win.mainView.endProcess();

                  this.engine_end_process(null);

            } else {
                  // Using PixelMath
                  var expression = "(m - 1)*$T/((2*m - 1)*$T - m)";
                  var P = new PixelMath;
                  if (channel >= 0) {
                        switch (channel) {
                              case 0:
                                    P.expression = expression;
                                    P.expression1 = "$T";
                                    P.expression2 = "$T";
                                    P.symbols = "m=" + midtones[0];
                                    break;
                              case 1:
                                    P.expression = "$T";
                                    P.expression1 = expression;
                                    P.expression2 = "$T";
                                    P.symbols = "m=" + midtones[1];
                                    break;
                              case 2:
                                    P.expression = "$T";
                                    P.expression1 = "$T";
                                    P.expression2 = expression;
                                    P.symbols = "m=" + midtones[2];
                                    break;
                        }
                        P.useSingleExpression = false;
                  } else {
                        P.expression = expression;
                        P.symbols = "m=" + midtones[0];
                        P.useSingleExpression = true;
                  }
                  P.createNewImage = false;
                  P.newImageColorSpace = PixelMath.SameAsTarget;
                  P.newImageSampleFormat = PixelMath.SameAsTarget;
                  console.writeln("Symbols " + P.symbols);
                  new_win.mainView.beginProcess(UndoFlag.NoSwapFile);
                  P.executeOn(new_win.mainView);
                  new_win.mainView.endProcess();
                  this.engine_end_process(null);
            }

      } else if (image_stretching == 'Logarithmic stretch') {

            if (res.forward) {
                  // stretched_pixel = log(1 + pixel * constant) / log(1 + constant)
                  // constant range from 500 to 5000
                  // start with 1000, large values will loose contrast
                  var mapping = "log(1+$T*" + res.degree + ")/log(1+" + res.degree + ")";
            } else {
                  throw new Error("Logarithmic stretch does not support reverse stretching");
            }
            this.runPixelMathSingleMappingEx(new_win.mainView.id, "logarithmic stretch", mapping, false, null, true, true, false);

      } else if (image_stretching == 'Asinh+Histogram stretch') {

            if (res.forward) {
                  // stretched_pixel = scale_factor * arcsinh(pixel / scale_factor)
                  // Typical scale_factor values range from 0.001 to 0.1.
                  // Start with 0.01
                  var mapping = "asinh($T / " + res.degree + ") / asinh(" + res.degree + ")";
            } else {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Asinh+Histogram stretch does not support reverse stretching");
            }
            this.runPixelMathSingleMappingEx(new_win.mainView.id, "asinh stretch", mapping, false, null, true, true, false);

      } else if (image_stretching == 'Square root stretch') {

            if (res.forward) {
                  // stretched_pixel = sqrt(pixel)
                  var mapping = "sqrt(" + res.degree + " * $T)";
            } else {
                  throw new Error("Square root stretch does not support reverse stretching");
            }
            this.runPixelMathSingleMappingEx(new_win.mainView.id, "sqrt stretch", mapping, false, null, true, true, false);

      } else if (image_stretching == 'Shadow stretch') {
            if (res.forward) {
                  var x1 = 0.15435;
                  var x2 = 0.36782;
                  var y1 = 0.35200;
                  var y2 = 0.63600;
                  y1 = res.degree * y1;
                  if (y1 <= x1) {
                        y1 = x1;
                  }
                  y2 = res.degree * y2;
                  if (y2 <= x2) {
                        y2 = x2;
                  }
                  if (y1 <= x1 && y2 <= x2) {
                        res.completed = true;
                  } else {
                        var P = new CurvesTransformation;
                        P.K = [ // x, y
                              [0.00000, 0.00000],
                              [x1, y1],
                              [x2, y2],
                              [1.00000, 1.00000]
                        ];
                        P.executeOn(new_win.mainView, false);
                  }
            } else {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Shadow stretch does not support reverse stretching");
            }

      } else if (image_stretching == 'Highlight stretch') {
            if (res.forward) {
                  var x1 = 0.15435;
                  var x2 = 0.36782;
                  var y1 = 0.25800;
                  var y2 = 0.62200;
                  y1 = res.degree * y1;
                  if (y1 <= x1) {
                        y1 = x1;
                  }
                  y2 = res.degree * y2;
                  if (y2 <= x2) {
                        y2 = x2;
                  }
                  if (y1 <= x1 && y2 <= x2) {
                        res.completed = true;
                  } else {
                        var P = new CurvesTransformation;
                        P.K = [ // x, y
                              [0.00000, 0.00000],
                              [x1, y1],
                              [x2, y2],
                              [1.00000, 1.00000]
                        ];
                        P.executeOn(new_win.mainView, false);
                  }
            } else {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Highlight stretch does not support reverse stretching");
            }

      } else {
            this.util.throwFatalError("Unknown image stretching method: " + image_stretching);
      }

      if (use_median) {
            if (channel >= 0) {
                  current_value = new_win.mainView.computeOrFetchProperty("Median").at(channel);
            } else {
                  current_value = new_win.mainView.image.median();
            }
            console.writeln(this.channelText(channel) + " median " + current_value);
      } else {
            current_value =this.findHistogramPeak(new_win, channel).normalizedPeakCol;
            console.writeln(this.channelText(channel) + " peak " + current_value);
      }

      if (res.iteration_number == 1) {
            // clipCount = stretchHistogramTransformAdjustShadows(new_win, channel, use_median);
      }

      // check where histograms are
      this.printImageStatistics(new_win, channel);

      var window_updated = false;

      if (res.completed) {
            // we are done
            console.writeln("*** Stop, stretch completed, current value " + current_value + ", target value" + target_value);
            window_updated = false;
            if (copy_window) {
                  new_win.forceClose();
            }
      } else if (res.forward && current_value > target_value + 0.1 * target_value) {
            // We are above the target value, ignore this iteration
            res.skipped++;
            if (!copy_window) {
                  res.forward = false;
            }
            // this.util.closeOneWindow(new_win);
            if (res.skipped > res.maxskipped) {
                  console.writeln("*** Stop, we are past the target, skipped " + res.skipped + ", current value " + current_value + ", target value " + target_value);
                  res.completed = true;
            } else {
                  console.writeln("*** Skip, we are past the target, skip this iteration, skipped + " + res.skipped + ", current value " + current_value + ", target value " + target_value);
            }
            if (copy_window) {
                  new_win.forceClose();
            }
      } else if (!res.forward && current_value < target_value + 0.1 * target_value) {
            // We are below the target value, ignore this iteration
            res.skipped++;
            res.forward = true;
            // this.util.closeOneWindow(new_win);
            console.writeln("*** Skip, we are past the target, skipped " + res.skipped + ", current value " + current_value + ", target value " + target_value);
            // res.completed = true;
            if (copy_window) {
                  new_win.forceClose();
            }
      } else {
            window_updated = true;
            if (current_value < target_value - 0.1 * target_value) {
                  console.writeln("*** Continue stretch iteration " + res.iteration_number + ", current value " + current_value + ", target value " + target_value);
            } else {
                  // we are close enough, we are done
                  console.writeln("*** Stop, stretch completed, we are close enough, current value " + current_value + ", target value" + target_value);
                  res.completed = true;
            }
            if (copy_window) {
                  // use new window and copy keywords
                 this.setTargetFITSKeywordsForPixelmath(new_win, this.getTargetFITSKeywordsForPixelmath(res.win));
                  // close old image
                  var image_id = res.win.mainView.id;
                  console.writeln("Close old window " + image_id);
                  res.win.forceClose();
                  // rename new as old
                  console.writeln("Rename new window " + new_win.mainView.id + " to " + image_id);
                  this.util.windowRename(new_win.mainView.id, image_id);
                  res.win = new_win;
            }
            res.clipCount += clipCount;
            console.writeln("*** Clipped total of " + res.clipCount + " pixels");
      }

      console.writeln("*** end iteration " + res.iteration_number + ", " + this.channelText(channel));
      console.writeln("****************************************************************\n");

      return window_updated;
}

runHistogramTransform(GC_win, iscolor, type)
{
      var roi = null;

      // Check for valid type values
      switch (type) {
            case 'stars':
            case 'mask':
                  var run_adjust_shadows_if = false;
                  break;
            case 'channel':
            case 'RGB':
            case 'R':
            case 'G':
            case 'B':
            case 'L':
            case 'H':
            case 'S':
            case 'O':
            case 'C':
                  var run_adjust_shadows_if = true;
                  break;
            default:
                  this.util.throwFatalError("Bad runHistogramTransform type value " + type);
      }
      console.writeln("runHistogramTransform, type " + type + ", iscolor " + iscolor, ", stretch_adjust_shadows " + this.par.stretch_adjust_shadows.val);

      if (type == 'stars') {
            var image_stretching = this.par.stars_stretching.val;
      } else {
            var image_stretching = this.local_image_stretching;
      }
      if (image_stretching == 'None') {
            if (type == 'mask') {
                  image_stretching = 'Auto STF';
            } else {
                  return GC_win;
            }
      }
      if (run_adjust_shadows_if && (this.par.stretch_adjust_shadows.val == "before" || this.par.stretch_adjust_shadows.val == "both")) {
            console.writeln("runHistogramTransform adjust shadows");
            this.adjustShadows(GC_win, this.par.stretch_adjust_shadows_perc.val);
      }
      if (type == 'mask') {
            console.writeln("runHistogramTransform for a mask using " + image_stretching);
      } else {
            console.writeln("runHistogramTransform using " + image_stretching);
      }
      switch (type) {
            case 'stars':
                  var flowchart_name = ":stars";
                  break;
            case 'mask':
                  var flowchart_name = ":mask";
                  break;
            default:
                  var flowchart_name = "";
                  break;
      }

      if (type != 'stars' && type != 'mask' && !this.global.get_flowchart_data) {
            // Log sky analysis, and select stretching method if Auto and sky analysis option is set
            image_stretching = this.skyAnalysisStretching(GC_win, image_stretching);
      }

      if (image_stretching == 'MultiscaleAdaptiveStretch' && this.par.MAS_backgroundReference.val) {
            var roi = this.findTrueBackground(GC_win, false);
            if (roi != null) {
                  console.writeln("  Found background reference at ROI: (" + roi.x0 + ", " + roi.y0 + ") - (" + roi.x1 + ", " + roi.y1 + ")");
            } else {
                  console.writeln("  No valid background reference found, proceeding without background ROI");
            }
      }

      if (type != 'stars' && type != 'mask' && this.global.get_flowchart_data && this.skyAnalysisSelectsStretching()) {
            // Stretching method is selected by sky analysis during processing
            var node = this.flowchart.flowchartOperation(this.autoStretchingName + flowchart_name);
      } else {
            var node = this.flowchart.flowchartOperation(image_stretching + flowchart_name, this.image_stretching_auto && type != 'stars' && type != 'mask');
      }
      if (this.global.get_flowchart_data) {
            return GC_win;
      }

      var stf = null;
      var targetBackground; // to be compatible with 'use strict';
      if (type == 'mask') {
            switch (image_stretching) {
                  case 'Masked+Histogram Stretch':
                  case 'Histogram stretch':
                  case 'Logarithmic stretch':
                  case 'Asinh+Histogram stretch':
                  case 'Square root stretch':
                  case 'Shadow stretch':
                  case 'Highlight stretch':
                        // Iterative stretch for a mask is very slow, just use Auto STF
                        image_stretching = 'Auto STF';
                        break;
                  default:
                        break;
            }
      }
      //if (image_stretching == 'Auto STF' || type == 'mask') {
      if (image_stretching == 'Auto STF') {
            var shadowsClipping; // to be compatible with 'use strict';
            if (type == 'mask') {
                  targetBackground = this.global.DEFAULT_AUTOSTRETCH_TBGND;
                  shadowsClipping = this.global.DEFAULT_AUTOSTRETCH_SCLIP;
            } else {
                  targetBackground = this.par.STF_targetBackground.val;
                  shadowsClipping = this.par.STF_shadowsClipping.val;
            }
            this.runHistogramTransformAutoSTF(GC_win, iscolor, targetBackground, shadowsClipping);

      } else if (image_stretching == 'MultiscaleAdaptiveStretch') {
            GC_win = this.runHistogramTransformMultiscaleAdaptiveStretch(GC_win, image_stretching, roi);

      } else if (image_stretching == 'VeraLuxHMS') {
            GC_win = this.runHistogramTransformVeraLuxHMS(GC_win, image_stretching);

      } else if (image_stretching == 'Masked Stretch') {
            GC_win = this.runHistogramTransformMaskedStretch(GC_win, image_stretching, false);

      } else if (image_stretching == 'Masked+Histogram Stretch') {
            GC_win = this.runHistogramTransformMaskedStretch(GC_win, image_stretching, true);

      } else if (image_stretching == 'Arcsinh Stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.runHistogramTransformArcsinhStretch(GC_win, image_stretching, false);

      } else if (image_stretching == 'Asinh+Histogram stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.runHistogramTransformArcsinhStretch(GC_win, image_stretching, true);

      } else if (image_stretching == 'Histogram stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.stretchHistogramTransformIterations(GC_win, iscolor, image_stretching, this.par.histogram_stretch_target.val, null);

      } else if (image_stretching == 'Logarithmic stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.stretchFunctionIterations(GC_win, iscolor, image_stretching, this.par.other_stretch_target.val, 10);

      } else if (image_stretching == 'Square root stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.stretchFunctionIterations(GC_win, iscolor, image_stretching, this.par.other_stretch_target.val, 1);

      } else if (image_stretching == 'Shadow stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.stretchFunctionIterations(GC_win, iscolor, image_stretching, this.par.other_stretch_target.val, 1);

      } else if (image_stretching == 'Highlight stretch') {
            this.global.skip_process_value_save = true;
            GC_win = this.stretchFunctionIterations(GC_win, iscolor, image_stretching, this.par.other_stretch_target.val, 1);

      } else if (image_stretching == 'Histogram direct') {
            this.histogramDirectStretch(GC_win, image_stretching, iscolor, this.par.other_stretch_target.val);

      } else {
            this.util.throwFatalError("Bad image stretching value " + image_stretching + " with type " + type);
      }
      this.global.skip_process_value_save = false;
      this.util.setFITSKeyword(GC_win, "AutoIntegrateNonLinear", image_stretching, "");
      this.engine_end_process(node, GC_win, image_stretching);
      if (type != 'mask' && this.util.step_recorder != null) {
            this.util.step_recorder.recordThumbnail(node, GC_win.mainView.id, true);
      }

      if (run_adjust_shadows_if && (this.par.stretch_adjust_shadows.val == "after" || this.par.stretch_adjust_shadows.val == "both")) {
            console.writeln("runHistogramTransform adjust shadows");
            this.adjustShadows(GC_win, this.par.stretch_adjust_shadows_perc.val);
      }

      this.guiUpdatePreviewWin(GC_win);
      return GC_win;
}

runACDNRReduceNoise(imgWin, maskWin)
{
      if (!this.par.use_ACDNR_noise_reduction.val 
          || this.par.ACDNR_noise_reduction.val == 0.0 
          || this.par.use_noisexterminator.val
          || this.par.use_deepsnr.val
          || this.par.use_mldenoise.val)
      {
            // Skip if not configured or using AI based noise reduction
            return;
      }
      this.util.addProcessingStepAndStatusInfo("ACDNR noise reduction on " + imgWin.mainView.id + (maskWin != null ? " using mask " + maskWin.mainView.id : " without mask"));
      var node = this.flowchart.flowchartOperation("ACDNR");
      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new ACDNR;
      P.applyToChrominance = false;
      P.sigmaL = this.par.ACDNR_noise_reduction.val;
      P.amountL = 0.50;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (maskWin != null) {
            /* Remove noise from dark parts of the image. */
            this.setMaskChecked(imgWin, maskWin);
            imgWin.maskInverted = true;
      }

      P.executeOn(imgWin.mainView, false);

      if (maskWin != null) {
            imgWin.removeMask();
      }

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "", imgWin.mainView.id);

      this.engine_end_process(node, imgWin, "ACDNR:noise");

      this.guiUpdatePreviewWin(imgWin);
}

noiseSuperStrong()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 4.000, 0.70, 3],
            [true, true, 0.000, true, 3.000, 0.60, 3],
            [true, true, 0.000, true, 2.000, 0.60, 2],
            [true, true, 0.000, true, 1.000, 0.50, 1],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];

      return P;
}

noiseStronger()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 5.000, 0.50, 3],
            [true, true, 0.000, true, 3.000, 0.50, 3],
            [true, true, 0.000, true, 2.000, 0.50, 2],
            [true, true, 0.000, true, 1.000, 0.50, 1],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];
      
      return P;
}

noiseStrong()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 4.000, 0.50, 3],
            [true, true, 0.000, true, 2.000, 0.50, 2],
            [true, true, 0.000, true, 1.000, 0.50, 2],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];

      return P;
}

noiseMild()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 3.000, 0.50, 3],
            [true, true, 0.000, true, 1.000, 0.50, 1],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];

      return P;
}

noiseVeryMild()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 1.000, 0.50, 2],
            [true, true, 0.000, true, 0.500, 0.50, 2],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];

      return P;
}

noiseSuperMild()
{
      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, true, 1.000, 0.50, 1],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, true, 0.500, 0.50, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];

      return P;
}

runMultiscaleLinearTransformReduceNoise(imgWin, maskWin, strength)
{
      if (strength == 0) {
            return;
      }

      if (maskWin != null) {
            console.writeln("runMultiscaleLinearTransformReduceNoise on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id + ", strength " + strength);
      } else {
            console.writeln("runMultiscaleLinearTransformReduceNoise on " + imgWin.mainView.id + ", strength " + strength);
      }
      var node = this.flowchart.flowchartOperation("MultiscaleLinearTransform:noise");

      if (this.global.get_flowchart_data) {
            return;
      }

      switch (strength) {
            case 1:
                  var P = this.noiseSuperMild();
                  break;
            case 2:
                  var P = this.noiseVeryMild();
                  break;
            case 3:
                  var P = this.noiseMild();
                  break;
            case 4:
                  var P = this.noiseStrong();
                  break;
            case 5:
                  var P = this.noiseStronger();
                  break;
            case 6:
                  var P = this.noiseSuperStrong();
                  break;
            default:
                  this.util.throwFatalError("Bad noise reduction value " + strength);
      } 

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (maskWin != null) {
            /* Remove noise from dark parts of the image. */
            this.setMaskChecked(imgWin, maskWin);
            imgWin.maskInverted = true;
      }

      P.executeOn(imgWin.mainView, false);

      if (maskWin != null) {
            imgWin.removeMask();
      }

      this.printAndSaveProcessValues(P, "noise_" + this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "MultiscaleLinearTransform:noise");

      imgWin.mainView.endProcess();
}

runBlurXTerminator(imgWin, correct_only)
{
      console.writeln("BlurXTerminator on " + imgWin.mainView.id + ", sharpen stars " + this.par.bxt_sharpen_stars.val +
                  ", adjust star halos " + this.par.bxt_adjust_halo.val + ", sharpen nonstellar " + this.par.bxt_sharpen_nonstellar.val +
                  ", correct only " + correct_only);
      if (correct_only) {
            var node = this.flowchart.flowchartOperation("BlurXTerminator:correct only");
      } else {
            var node = this.flowchart.flowchartOperation("BlurXTerminator");
      }

      if (this.global.get_flowchart_data) {
            return;
      }

      if (this.par.bxt_psf.val > 0) {
            var auto_psf = false;
            var psf = this.par.bxt_psf.val;
            console.writeln("Using user given PSF " + psf);
      } else if (this.par.bxt_median_psf.val) {
            var auto_psf = false;
            var psf = this.medianFWHM;
            if (psf == null) {
                  // Get psf from image header
                  psf = this.util.getKeywordValue(imgWin, "AutoIntegrateMEDFWHM");
                  if (psf != null) {
                        // Convert to number
                        psf = parseFloat(psf);
                  }
            }
            if (psf == null) {
                  this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
                  this.util.throwFatalError("Cannot run BlurXTerminator, AutoIntegrateMEDFWHM is not calculated. Maybe ImageAnalysis was not run, or not using XISF/FITS image with proper header values.");
            }
            console.writeln("Using PSF " + psf + " from AutoIntegrateMEDFWHM value");
      } else if (this.par.bxt_image_psf.val) {
            var auto_psf = false;
            var psf = this.getImagePSF(imgWin);
            console.writeln("BlurXTerminator using PSF " + psf + " calculated from image");
      } else {
            var auto_psf = true;
            var psf = 0.0;
            console.writeln("Using auto PSF");
      }

      try {
            var P = new BlurXTerminator;
            P.correct_only = correct_only;
            P.sharpen_stars = this.par.bxt_sharpen_stars.val;
            P.adjust_star_halos = this.par.bxt_adjust_halo.val;
            P.nonstellar_diameter = psf;
            P.auto_nonstellar_psf = auto_psf;
            P.sharpen_nonstellar = this.par.bxt_sharpen_nonstellar.val;
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("BlurXTerminator failed");
            console.criticalln(err);
            console.criticalln("Maybe BlurXTerminator is not installed, AI is missing or platform is not supported");
            this.util.throwFatalError("BlurXTerminator failed");
      }

      /* Execute on image.
       */
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgWin.mainView, false);
      
      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "BlurXTerminator");
}

runNoiseXTerminator(imgWin)
{
      var node = this.flowchart.flowchartOperation("NoiseXTerminator");
      if (this.global.get_flowchart_data) {
            return;
      }
      console.writeln("Run NoiseXTerminator using denoise " + this.par.nxt_denoise.val + " and iterations " + this.par.nxt_iterations.val);

      try {
            var P = new NoiseXTerminator;
            P.denoise = this.par.nxt_denoise.val;

            P.enable_color_separation = this.par.nxt_enable_color_separation.val;
            P.enable_frequency_separation = this.par.nxt_enable_frequency_separation.val;
            P.denoise_intensity = this.par.nxt_denoise_intensity.val;
            P.denoise_color = this.par.nxt_denoise_color.val;
            P.denoise_high_freq = this.par.nxt_denoise_hf.val;
            P.denoise_low_freq = this.par.nxt_denoise_lf.val;
            P.frequency_scale = 5 * this.par.nxt_frequency_scale.val;
            P.iterations = this.par.nxt_iterations.val;
            P.overlap = this.par.nxt_tile_overlap.val;
            if (this.process_narrowband && this.par.narrowband_normalization.val && P.overlap < 0.5) {
                  // Tile borders can be visible in the background with narrowband normalization
                  console.writeln("Narrowband normalization is used, set tile overlap to 0.5");
                  P.overlap = 0.5;
            }

            /*
            2026-12-10: Default settings for NoiseXTerminator in RC Astro Suite 2.7
            var P = new NoiseXTerminator;
            P.ml_version = 0;
            P.denoise = 0.90;
            P.enable_color_separation = false;
            P.enable_frequency_separation = false;
            P.denoise_intensity = 0.90;
            P.denoise_color = 0.90;
            P.denoise_high_freq = 0.90;
            P.denoise_low_freq = 0.90;
            P.denoise_intensity_high_freq = 0.90;
            P.denoise_intensity_low_freq = 0.90;
            P.denoise_color_high_freq = 0.90;
            P.denoise_color_low_freq = 0.90;
            P.frequency_scale = 25.0;
            P.iterations = 2;
            P.detail = 0.15;
            P.overlap = 0.20;
            */
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("NoiseXTerminator failed");
            console.criticalln(err);
            console.criticalln("Maybe NoiseXTerminator is not installed, AI is missing or platform is not supported");
            this.util.throwFatalError("NoiseXTerminator failed");
      }

      /* Execute on image.
       */
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgWin.mainView, false);
      
      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "NoiseXTerminator");
}

runMLDenoise(imgWin)
{
      var node = this.flowchart.flowchartOperation("MLDenoise");
      if (this.global.get_flowchart_data) {
            return;
      }

      var modelPath = this.getMLModelPath("MLDenoise", this.par.mldenoise_model_path);

      console.writeln("Run MLDenoise using amount " + this.par.mldenoise_amount.val + " and model " +
                      (modelPath == "" ? "default" : modelPath));

      try {
            var P = new MLDenoise;
            if (modelPath != "") {
                  P.modelPath = modelPath;
            }
            P.amount = this.par.mldenoise_amount.val;
            if (this.par.mldenoise_high_precision.val) {
                  if (MLDenoise.Precision_High === undefined) {
                        this.util.addWarningStatus("MLDenoise high precision inference is not available in this PixInsight version");
                  } else {
                        console.writeln("MLDenoise using high precision inference");
                        P.precision = MLDenoise.Precision_High;
                  }
            }
            if (this.par.mldenoise_local_support.val) {
                  if (P.mask === undefined) {
                        this.util.addWarningStatus("MLDenoise local support is not available in this PixInsight version");
                  } else {
                        console.writeln("MLDenoise using local support");
                        P.mask = true;
                  }
            }
            this.setMLGPUSessions(P, "MLDenoise", this.par.mldenoise_gpu_sessions.val);
            this.disableMLInferenceCache(P, "MLDenoise");
            // Other settings use the MLDenoise default values.
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            console.criticalln("MLDenoise failed");
            console.criticalln(err);
            console.criticalln("Maybe MLDenoise is not available in this PixInsight version, MLDenoise model path is incorrect, AI is missing or platform is not supported");
            if (modelPath == "") {
                  console.criticalln("MLDenoise model path is empty");
            }
            this.util.throwFatalError("MLDenoise failed. ");
      }
      this.checkMLModelPath(P, "MLDenoise", modelPath);

      /* Execute on image.
       */
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      var succp = P.executeOn(imgWin.mainView, false);

      imgWin.mainView.endProcess();

      if (!succp) {
            // For example GPU out of memory, do not continue with an image without noise reduction
            this.save_images_in_save_id_list(); // Save images so we can return with AutoContinue
            this.util.throwFatalError("MLDenoise failed on " + imgWin.mainView.id + ", see the console for the error");
      }

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "MLDenoise");
}

runDeepSNR(imgWin, linear)
{
      var node = this.flowchart.flowchartOperation("DeepSNR");
      if (this.global.get_flowchart_data) {
            return;
      }

      console.writeln("Run DeepSNR using amount " + this.par.deepsnr_amount.val);

      try {
            var P = new DeepSNR;
            P.linear = linear;
            P.amount = this.par.deepsnr_amount.val;
      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("DeepSNR failed");
            console.criticalln(err);
            console.criticalln("Maybe DeepSNR is not installed, AI is missing or platform is not supported");
            this.util.throwFatalError("DeepSNR failed");
      }

      console.writeln("runDeepSNR on " + imgWin.mainView.id + " using amount " + P.amount + ", linear " + linear);

      /* Execute on image.
       */
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgWin.mainView, false);
      
      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "DeepSNR");
}

// Note: Text names must match the flowchart operation names
getNoiseReductionName()
{
      if (this.par.use_noisexterminator.val) {
            return "NoiseXTerminator";
      } else if (this.par.use_deepsnr.val) {
            return "DeepSNR";
      } else if (this.par.use_mldenoise.val) {
            return "MLDenoise";
      } else {
            return "MultiscaleLinearTransform:noise";
      }
}

runNoiseReductionEx(imgWin, maskWin, strength, linear)
{
      console.writeln("runNoiseReductionEx on " + imgWin.mainView.id + ", linear " + linear);

      if (this.global.get_flowchart_data) {
            var node = this.flowchart.flowchartOperation(this.getNoiseReductionName());
            return;
      }
      if (this.par.use_noisexterminator.val) {
            this.runNoiseXTerminator(imgWin);
      } else if (this.par.use_deepsnr.val) {
            this.runDeepSNR(imgWin, linear);
      } else if (this.par.use_mldenoise.val) {
            this.runMLDenoise(imgWin);
      } else {
            this.runMultiscaleLinearTransformReduceNoise(imgWin, maskWin, strength);
      }
}

runNoiseReduction(imgWin, maskWin, linear)
{
      if (this.par.use_noisexterminator.val) {
            this.util.addProcessingStepAndStatusInfo("Noise reduction using NoiseXTerminator on " + imgWin.mainView.id);
      } else if (this.par.use_deepsnr.val) {
            this.util.addProcessingStepAndStatusInfo("Noise reduction using DeepSNR on " + imgWin.mainView.id);
      } else if (this.par.use_mldenoise.val) {
            this.util.addProcessingStepAndStatusInfo("Noise reduction using MLDenoise on " + imgWin.mainView.id);
      } else {
            if (maskWin == null) {
                  this.util.addProcessingStepAndStatusInfo("Noise reduction using MultiscaleLinearTransform on " + imgWin.mainView.id + " without mask");
            } else {
                  this.util.addProcessingStepAndStatusInfo("Noise reduction  using MultiscaleLinearTransform on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id);
            }
      }
      this.runNoiseReductionEx(imgWin, maskWin, this.par.noise_reduction_strength.val, linear);
}

runColorReduceNoise(imgWin)
{
      this.util.addProcessingStepAndStatusInfo("Color noise reduction on " + imgWin.mainView.id);
      var node = this.flowchart.flowchartOperation("TGVDenoise");

      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new TGVDenoise;
      P.rgbkMode = false;
      P.filterEnabledL = false;
      P.filterEnabledC = true;
      P.supportEnabled = true;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      /* Remove color noise from the whole image. */
      P.executeOn(imgWin.mainView, false);

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "TGVDenoise");

      this.guiUpdatePreviewWin(imgWin);
}

starReduceNoise(imgWin)
{
      this.util.addProcessingStepAndStatusInfo("Star noise reduction on " + imgWin.mainView.id);
      var node = this.flowchart.flowchartOperation("TGVDenoise" + (this.util.findKeywordName(imgWin, "AutoIntegrateStars") ? ":stars" : ""));

      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new TGVDenoise;
      P.rgbkMode = false;
      P.filterEnabledL = true;
      P.filterEnabledC = true;
      P.strengthL = 3.10000000;
      P.strengthC = 8.50000000;
      P.edgeProtectionL = 0.00310000;
      P.edgeProtectionC = 0.00570000;
      P.smoothnessL = 2.00000000;
      P.smoothnessC = 6.20000000;
      P.maxIterationsL = 15;
      P.maxIterationsC = 100;
      P.convergenceEnabledL = false;
      P.convergenceEnabledC = false;
      P.convergenceLimitL = 0.00400000;
      P.convergenceLimitC = 0.00400000;
      P.supportEnabled = false;
      P.supportViewId = "";
      P.supportPreview = false;
      P.supportRemovedWaveletLayers = 0;
      P.supportShadowsClip = 0.00000;
      P.supportHighlightsClip = 1.00000;
      P.supportMidtonesBalance = 0.50000;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgWin.mainView, false);

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "", imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "TGVDenoise");
}

/**
 * Calculate the median of an array of numbers.
 * @param {number[]} data - Array of numbers.
 * @returns {number} The median value.
 */
calculateMedian(data) 
{
      const sorted = data.slice().sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 !== 0
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Function to calculate standard deviation
calculateStdDev(array, median) 
{
      var sumSq = 0;
      for (var i = 0; i < array.length; i++) {
            var diff = array[i] - median;
            sumSq += diff * diff;
      }
      return Math.sqrt(sumSq / array.length);
}

/**
 * Calculate statistics for image background checks.
 * σ is estimated using the Median Absolute Deviation (MAD) scaled for a normal distribution.
 *
 * @param {win} - Image window
 * @returns {object} Object with median, stddev, mad, sigma.
 */
calculateImageStats(win)
{
      const med = win.mainView.image.median();

      // Compute the median absolute deviation (MAD)
      const mad = win.mainView.image.MAD();

      // Convert MAD to an approximation of σ for a normal distribution
      const sigma = mad * 1.4826;

      // Calculate stdandard deviation
      var stdDev = win.mainView.image.stdDev();

      return {
            median: med,
            stdDev: stdDev,
            mad: mad,
            sigma: sigma
      };
}

findBackgroundRegions(w, windowSize, stepSize, imageStats, testmode)
{
      console.writeln("Finding background regions in " + w.mainView.id + ", window size " + windowSize);

      var image = w.mainView.image;

      // Get image dimensions
      var width = image.width;
      var height = image.height;

      // Array to store background regions
      var backgroundRegions = [];

      // Iterate over the image with the defined window size
      var nchecked = 0;
      var tiles_excluded = 0;
      var scaled_exclusion_areas = this.util.getScaledExclusionAreas(this.global.exclusion_areas, w);
      var polygons = scaled_exclusion_areas.polygons;
      /* Rect is not a JavaScript object and creating a new one for every checked
         position is very slow to clean up with big images. We create the Rect
         only once and move it to the current position.
       */
      var rect = new Rect(0, 0, windowSize, windowSize);
      for (var y = windowSize, cnt = 0; y <= height - windowSize; y += stepSize, cnt++) {
            for (var x = windowSize; x <= width - windowSize; x += stepSize) {
                  if (polygons.length > 0) {
                        // Check if some part of the tile is inside the exclusion area
                        if (this.isPointExcluded(x, y, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x, y + windowSize, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x + windowSize, y, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x + windowSize, y + windowSize, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                  }

                  rect.moveTo(x, y);

                  /* Use the image variable saved above. Every w.mainView and
                     .image reference creates a new object that is not a
                     JavaScript object and cleaning them up is very slow.
                   */
                  var windowMedian = image.median(rect);
                  var windowStdDev = image.stdDev(rect);

                  // Check if the window meets the background criteria
                  if (windowMedian < imageStats.median
                        && windowMedian > imageStats.median - 2 * imageStats.sigma
                        && windowStdDev < 1.5 * imageStats.stdDev)
                  {
                        backgroundRegions.push({x: x, y: y, median: windowMedian, stdDev: windowStdDev, size: windowSize});
                  }
                  if (0 && windowStdDev <= imageStats.stdDev && windowMedian <= imageStats.median) {
                        backgroundRegions.push({x: x, y: y, median: windowMedian, stdDev: windowStdDev, size: windowSize});
                  }
                  nchecked++;
            }
            if (cnt % 10 == 0) {
                  this.checkCancel();
                  CoreApplication.processEvents();
                  this.util.runGarbageCollection();
            }
            if (testmode && cnt % 10 == 0) {
                  console.writeln("Checking " + x + " " + y + ", median " + windowMedian + ", std dev " + windowStdDev + ", background regions found: " + backgroundRegions.length);
                  console.flush();
            }
      }
      console.writeln("Total Background Regions Found: " + backgroundRegions.length + ", Total regions checked: " + nchecked + ", Excluded regions: " + tiles_excluded);

      return backgroundRegions;
}

// Select a region from background regions sorted by the median value.
// The darkest region can be dark only because of noise in one channel. From the darkest
// regions we take the one that has the color closest to the median color of them all.
selectBackgroundRegion(image, backgroundRegions, n_checked)
{
      var n_darkest = Math.min(backgroundRegions.length, Math.max(5, Math.floor(n_checked / 100)));
      if (image.numberOfChannels < 3 || n_darkest < 3) {
            return backgroundRegions[0];
      }
      var darkest = backgroundRegions.slice(0, n_darkest);
      var rect = new Rect(0, 0, darkest[0].size, darkest[0].size);
      for (var region of darkest) {
            rect.moveTo(region.x, region.y);
            region.rgb = [0, 1, 2].map(c => image.median(rect, c, c));
      }
      var target = [0, 1, 2].map(c => darkest.map(region => region.rgb[c]).sort((a, b) => a - b)[Math.floor(n_darkest / 2)]);
      var selected = null;
      for (var region of darkest) {
            // Color difference without the brightness difference
            var diff = region.rgb.map((value, c) => value - target[c]);
            var mean = (diff[0] + diff[1] + diff[2]) / 3;
            region.color_diff = diff.reduce((sum, d) => sum + (d - mean) * (d - mean), 0);
            if (selected == null || region.color_diff < selected.color_diff) {
                  selected = region;
            }
      }
      console.writeln("Selected background region from " + n_darkest + " darkest regions, median RGB " + selected.rgb +
                      ", median RGB of darkest regions " + target);
      return selected;
}

// Find a true background area in the image
// Go thgrough the image and find a background area
// A small area like 25x25 pixels has so much noise that its color is random, and that
// color is visible in the background of a stretched image. So we use an area of up to
// 100x100 pixels, see selectBackgroundRegion.
// Original code generated by ChatGTP o1-mini
findTrueBackground(w, testmode)
{
      if (this.par.skip_auto_background.val) {
            console.writeln("Do not try to find true background area in " + w.mainView.id);
            return null;
      }
      console.writeln("Finding true background area in " + w.mainView.id);

      var node = this.flowchart.flowchartOperation("findTrueBackground");

      if (this.global.get_flowchart_data) {
            return null;
      }

      if (!testmode) {
            // Try find existing background information
            var bg_image_id = this.autocontinue_prefix + "AutoBackgroundModel";
            var bg_win = this.util.findWindow(bg_image_id);
            if (bg_win != null) {
                  console.writeln("findTrueBackground:Found existing background information in " + bg_win.mainView.id);
                  let preview = bg_win.previewById("background");
                  if (preview.isNull) {
                        this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                        this.util.throwFatalError("Error: background preview not found from " + bg_image_id);
                  }
                  var rect = bg_win.previewRect(preview);
                  this.engine_end_process(node, bg_win, "findTrueBackground");
                  var roi = { x0: rect.x0, y0: rect.y0, x1: rect.x1, y1: rect.y1 };
                  console.writeln("findTrueBackground:Returning background region at " + roi.x0 + ", " + roi.y0 + ", " + roi.x1 + ", " + roi.y1);
                  return roi;
            }
      }
      var image = w.mainView.image;

      // Get image dimensions
      var width = image.width;
      var height = image.height;

      console.writeln("Calculate image stats...");
      console.flush();

      var imageStats = this.calculateImageStats(w);
      
      console.writeln("Find background regions...");
      console.flush();

      // Find background regions, use a small window if there is no larger background area
      var largeWindowSize = Math.min(100, Math.max(25, Math.floor(Math.min(width, height) / 20)));
      for (var windowSize of [ largeWindowSize, 25 ]) {
            var stepSize = Math.max(10, Math.floor(windowSize / 4));
            var backgroundRegions = this.findBackgroundRegions(w, windowSize, stepSize, imageStats, testmode);
            if (backgroundRegions.length > 0) {
                  break;
            }
      }

      // Sort the background regions by median value
      backgroundRegions.sort(function(a, b) {
            return a.median - b.median;
      });

      if (backgroundRegions.length > 0) {
            if (testmode) {
                  // Output the results
                  var n_regions = 10;
                  console.writeln("Coordinates of Background Regions (Top-Left Corner):");
                  for (var i = 0; i < backgroundRegions.length && i < n_regions; i++) {
                        console.writeln(backgroundRegions[i].toSource());
                  }
            } else {
                  n_regions = 1;
            }
            console.writeln("findTrueBackground:Total Background Regions Found: " + backgroundRegions.length);

            var n_checked = Math.floor((width / stepSize) * (height / stepSize));
            var selected = this.selectBackgroundRegion(image, backgroundRegions, n_checked);
            // Put the selected region first
            backgroundRegions.splice(backgroundRegions.indexOf(selected), 1);
            backgroundRegions.unshift(selected);

            var roi = { x0: backgroundRegions[0].x, y0: backgroundRegions[0].y, x1: backgroundRegions[0].x + windowSize, y1: backgroundRegions[0].y + windowSize };
            
            var bw_id = this.util.ensure_win_prefix("AutoBackgroundModel");
            console.writeln("findTrueBackground:create new " + bw_id + " window");
            var bw = this.util.forceCopyWindow(w, bw_id);

            // Optionally, highlight the found region on the image
            // Draw only first region
            if (this.gui) {
                  console.writeln("findTrueBackground:Highlighting background region");
                  var bitmap = this.util.createEmptyBitmap(width, height, 0x00C0C0C0);  // transparent background
                  var graphics = new Graphics(bitmap);
                  graphics.pen = new Pen(0xFFFF0000, 4);
                  graphics.transparentBackground = true;

                  for (var i = 0; i < backgroundRegions.length && i < n_regions; i++) {
                        var region = backgroundRegions[i];
                        var x = region.x;
                        var y = region.y;

                        // Create a rectangle
                        graphics.drawRect(x, y, x + windowSize, y + windowSize);
                  }
                  graphics.end();

                  bw.mainView.beginProcess(UndoFlag.NoSwapFile);
                  bw.mainView.image.blend(bitmap);
                  bw.mainView.endProcess();
                  bitmap.clear();
            }

            console.writeln("findTrueBackground:create preview");
            bw.createPreview( roi.x0, roi.y0, roi.x1, roi.y1, "background" );

            if (0 && !this.util.findKeywordName(w, "AutoIntegrateNonLinear") && this.imageIsLinear(w, imageStats.median, imageStats.stdDev)) {
                  // Autostretch for the convenience of the user
                  // For now keep original format so pixel values are not changed
                  this.applyAutoSTF(
                        bw.mainView,
                        this.global.DEFAULT_AUTOSTRETCH_SCLIP,
                        this.global.DEFAULT_AUTOSTRETCH_TBGND,
                        false,
                        false);
            }
            this.iconized_image_ids.push(bw_id);

            this.engine_end_process(node, w, "findTrueBackground");

            console.writeln("findTrueBackground:Returning background region at " + roi.x0 + ", " + roi.y0 + ", " + roi.x1 + ", " + roi.y1);
            return roi;
      } else {
            this.util.addCriticalStatus("findTrueBackground:No background regions found matching the criteria in image " + w.mainView.id);
            return null;
      }
}

runBackgroundNeutralization(imgWin, find_true_background = true, skip_flowchart = false)
{
      var imgView = imgWin.mainView;
      this.util.addProcessingStepAndStatusInfo("Background neutralization on " + imgView.id);

      if (find_true_background) {
            var roi = this.findTrueBackground(imgWin, false);
      } else {
            var roi = null;
      }

      if (skip_flowchart) {
            node = null;
      } else {
            var node = this.flowchart.flowchartOperation("BackgroundNeutralization");
            if (this.global.get_flowchart_data) {
                  return null;
            }
      }

      var P = new BackgroundNeutralization;
      if (roi != null) {
            console.writeln("Background neutralization using background region at " + roi.x0 + ", " + roi.y0 + ", " + roi.x1 + ", " + roi.y1);
            P.useROI = true;
            P.roiX0 = roi.x0;
            P.roiY0 = roi.y0;
            P.roiX1 = roi.x1;
            P.roiY1 = roi.y1;
      }

      imgView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgView, false);

      imgView.endProcess();

      this.printAndSaveProcessValues(P, "", imgView.id);
      this.engine_end_process(node, imgWin, "BackgroundNeutralization");

      this.guiUpdatePreviewId(imgView.id);

      return roi;
}

// Point-in-polygon test using ray casting algorithm
isPointInPolygon(x, y, polygon) {
   var inside = false;
   for (var i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      var xi = polygon[i].x, yi = polygon[i].y;
      var xj = polygon[j].x, yj = polygon[j].y;
      
      var intersect = ((yi > y) != (yj > y)) && 
                      (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
   }
   return inside;
}

// Function to check if a point is inside any exclusion area
// This can be used by other scripts to implement exclusion functionality
isPointExcluded(x, y, exclusionAreas) {
   for (var i = 0; i < exclusionAreas.length; i++) {
      if (this.isPointInPolygon(x, y, exclusionAreas[i])) {
         return true;
      }
   }
   return false;
}

findSampleFromTile(tileNumber, x, y, x_size, y_size, backgroundRegions, selectedRegions)
{
      // Find a sample in the background regions
      var foundRegions = [];
      for (var i = 0; i < backgroundRegions.length; i++) {
            var region = backgroundRegions[i];
            if (region.x >= x && region.x < x + x_size && region.y >= y && region.y < y + y_size) {
                  foundRegions.push(region);
            }
      }
      if (foundRegions.length > 0) {
            // Sort by median ascending, then within the bottom quartile pick the
            // candidate with the lowest stdDev: low brightness + low variance = best background
            foundRegions.sort(function(a, b) { return a.median - b.median; });
            var bottomQuartile = foundRegions.slice(0, Math.max(1, Math.floor(foundRegions.length * 0.25)));
            bottomQuartile.sort(function(a, b) { return a.stdDev - b.stdDev; });
            let sample = bottomQuartile[0];
            selectedRegions.push(sample);
            console.writeln("Tile " + tileNumber + ", " + foundRegions.length + " samples" + ", best sample at x " + sample.x + ", y " + sample.y + ", median " + sample.median + ", std dev " + sample.stdDev);
      } else {
            // No sample found in this area, so we can skip it
            console.writeln("Tile " + tileNumber + ", no samples");
      }
}

runDBEprocess(imgWin, image_samples)
{
      var data = image_samples.data;
      var samples = image_samples.samples;

      console.writeln("DBE on " + imgWin.mainView.id  + ", normalize " + this.par.dbe_normalize.val);
      // console.writeln("data: " + data.toSource());
      // console.writeln("samples: " + samples.toSource());

      var P = new DynamicBackgroundExtraction;
      P.data = data;    // x, y, z0, w0, z1, w1, z2, w2
      P.numberOfChannels = imgWin.mainView.image.numberOfChannels;
      P.derivativeOrder = 2;
      P.smoothing = 0.250;
      P.ignoreWeights = false;
      P.modelId = "";
      P.modelWidth = 0;
      P.modelHeight = 0;
      P.downsample = 2;
      P.modelSampleFormat = DynamicBackgroundExtraction.f32;
      P.targetCorrection = DynamicBackgroundExtraction.Subtract;
      P.normalize = this.par.dbe_normalize.val;
      P.discardModel = this.par.GC_output_background_model.val ? false : true;
      P.replaceTarget = true;
      P.correctedImageId = "";
      P.correctedImageSampleFormat = DynamicBackgroundExtraction.SameAsTarget;
      P.samples = samples;          // x, y, radius, symmetries, axialCount, isFixed, z0, w0, z1, w1, z2, w2
      P.imageWidth = imgWin.mainView.image.width;
      P.imageHeight = imgWin.mainView.image.height;
      P.symmetryCenterX = 0.500000;
      P.symmetryCenterY = 0.500000;
      P.tolerance = 0.500;
      P.shadowsRelaxation = 3.000;
      P.minSampleFraction = 0.050;
      P.defaultSampleRadius = image_samples.radius;
      P.samplesPerRow = this.par.dbe_samples_per_row.val;
      P.minWeight = this.par.dbe_min_weight.val;
      P.sampleColor = 4292927712;
      P.selectedSampleColor = 4278255360;
      P.selectedSampleFillColor = 0;
      P.badSampleColor = 4294901760;
      P.badSampleFillColor = 2164195328;
      P.axisColor = 4292927712;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(imgWin.mainView, false);

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, this.findChannelFromNameIf(imgWin.mainView.id), imgWin.mainView.id);

      this.engine_end_process(null);

      this.iconized_image_ids.push(imgWin.mainView.id + "_background");
}

/**
 * Calculate the weight for a DBE sample.
 *
 * @param {number} sampleMedian - Sigma-clipped median of the sample region.
 * @param {number} globalBackground - Estimated this.global background level.
 * @param {number} tolerance - Tolerance value controlling weight sensitivity.
 * @returns {number} Weight (between 0 and 1).
 */
calculateSampleWeight(sampleMedian, globalBackground, tolerance) 
{
      // Compute the absolute difference between sample background and this.global background
      var delta = Math.abs(sampleMedian - globalBackground);
      
      // Compute weight using an exponential decay function.
      // A smaller tolerance makes the weight drop off more rapidly.
      var weight = Math.exp(- (delta * delta) / (2 * tolerance * tolerance));
      return weight;
}

/**
 * Calculates the minimum normalized distance from a sample point to any image edge
 * Normalized value [0, 1] where 0 is at the edge and 1 is at the center
 * 
 * @param {Object} region - The region point with x, y coordinates
 * @param {Number} width - Image width in pixels
 * @param {Number} height - Image height in pixels
 * @return {Number} The minimum distance to any edge in range [0, 1]
 */
calculateNormalizedDistanceFromEdge(region, width, height) {
      // Calculate distance to each edge
      const distToLeft = region.x / (width / 2);
      const distToRight = (width - region.x) / (width / 2);
      const distToTop = region.y / (height / 2);
      const distToBottom = (height - region.y) / (height / 2);
      
      // Return the minimum distance
      return Math.min(distToLeft, distToRight, distToTop, distToBottom);
}

/**
 * Outlier factor calculation
 * 
 * @param {Number} value - The sample value
 * @param {Number} median - The median value (this.global or local)
 * @param {Number} stdDev - The standard deviation (this.global or local)
 * @return {Number} Scaled outlier factor between 0.2 and 1.0
 */
calculateOutlierFactor(value, median, stdDev) 
{
      // Only consider values above the median as "bright" outliers
      // If value is below median, no outlier factor (return 1.0 - full weight)
      if (value <= median) {
          return 1.0; // No reduction in factor for values below or equal to median
      }
      
      // Calculate z-score only for values above median (bright outliers)
      const zScore = (value - median) / (stdDev > 0 ? stdDev : 1);
      
      // Use a more gradual scaling function
      // This allows outliers to still contribute, but with reduced weight
      
      // Option 1: Sigmoid-like with minimum threshold
      const minFactor = 0.2;  // Even extreme outliers retain 20% weight
      const scaleFactor = 2.0; // Controls how quickly weight drops off
      
      return minFactor + (1 - minFactor) / (1 + Math.pow(zScore / scaleFactor, 2));
      
      // Option 2: Linear scaling with clamping
      // const minFactor = 0.2;
      // const maxZScore = 3.0;  // z-score at which we reach minimum factor
      // return Math.max(minFactor, 1.0 - (zScore / maxZScore) * (1.0 - minFactor));
}

///**
// * Map the DBE weight mode parameter to the internal mode number used when
// * calculating sample weights.
// *
// * @returns {Number} 0 for Strict, 1 for Balanced and 2 for Background noise
// */
getDBEweightMode()
{
      switch (this.par.dbe_weight_mode.val) {
            case 'Strict':
                  return 0;
            case 'Balanced':
                  return 1;
            case 'Background noise':
                  return 2;
            default:
                  console.writeln("findDBEsamples:unknown DBE weight mode " + this.par.dbe_weight_mode.val + ", using Balanced");
                  return 1;
      }
}

///**
// * Calculate the optimal weight for a sample based on various factors
// *
// * @param {Object} image - Image window
// * @param {Object} region - The sample point with x, y coordinates
// * @param {Number} channel - The color channel (0, 1, 2 for RGB)
// * @param {Object} channelStats - Channel statistics object for channel containing mean, median, stdDev, etc.
// * @param {Object} regionStats - Statistics object for the reqion containing mean, median, stdDev, etc.
// * @param {Object} firstSample - Boolean indicating if this is the first sample
// * @returns {Number} The calculated weight for the sample
// */
calculateOptimalWeight(image, region, channel, channelStats, regionStats, firstSample, imageStats, dbe_weightmode)
{
      // Base weight starts at 1.0
      let weight = 1.0;

      // 1. Signal-to-noise ratio factor
      // Higher SNR gets higher weight
      const snr = regionStats.mean / regionStats.stdDev;
      const snrFactor = Math.min(0.5 + 0.5 * Math.min(1.0, snr / 10), 1.0); // Cap at 1.0
      weight *= snrFactor;
      
      if (dbe_weightmode == 2) {
            // 2. Outlier detection
            // Down-weights samples above the background level. Scale against MAD-sigma:
            // channelStats.stdDev is inflated by stars and nebula (0.0097 vs 0.0003 here),
            // which puts the roll-off far outside the range any candidate can reach.
            // One-sided by design — samples below the median are pure background.
            var outlierFactor = this.calculateOutlierFactor(
                                    regionStats.mean,
                                    channelStats.median,
                                    imageStats.sigma);
      } else {
            var outlierFactor = this.calculateOutlierFactor(
                                    regionStats.mean,     // Sample region mean
                                    channelStats.median,  // Global median reference
                                    channelStats.stdDev   // Global standard deviation
            );
      }
      weight *= outlierFactor;
      
      // 3. Edge proximity factor - adjust weight based on distance from edge

      // Normalized value [0, 1] where 0 is at the edge and 1 is at the center
      const normalizedDist = this.calculateNormalizedDistanceFromEdge(region, image.width, image.height);
      
      switch (this.par.dbe_edge_weight.val) {
            case 'Favor center':
                  // Reduce weight for edge samples.
                  // This helps prevent edge artifacts from affecting the model.
                  var edgeFactor = 0.5 + 0.5 * normalizedDist;
                  break;
            case 'Favor edges':
                  // Increase weight for edge samples.
                  // This helps the model better fit edge vignetting.
                  var edgeFactor = 0.7 + 0.3 * (1 - normalizedDist);
                  break;
            case 'Neutral':
            default:
                  // Neutral factor, distance from the edge does not change the weight.
                  var edgeFactor = 1.0;
                  break;
      }

      weight *= edgeFactor;
      
      // 4. Local gradient strength
      // In areas with strong gradients, we might want higher weights
      // const gradientStrength = regionStats.localGradient / regionStats.mean;
      // const gradientFactor = Math.min(1.0, 0.5 + gradientStrength);
      // weight *= gradientFactor;
      
      if (dbe_weightmode == 0){
            // 5. Sample region uniformity — normalised against global noise level (MAD-sigma)
            // so the factor is consistent across linear and stretched images regardless of mean level
            const noiseSigma = (imageStats && imageStats.sigma > 1e-10) ? imageStats.sigma : 1e-4;
            var uniformityFactor = Math.exp(-regionStats.stdDev / noiseSigma);
      } else if (dbe_weightmode == 1) {
            // 5. Sample region uniformity — normalised against global noise level (MAD-sigma)
            // so the factor is consistent across linear and stretched images regardless of mean level
            const noiseSigma = (imageStats && imageStats.sigma > 1e-10) ? imageStats.sigma : 1e-4;
            const excess = Math.max(0, regionStats.stdDev / noiseSigma - 1.0);
            var uniformityFactor = Math.exp(-2.0 * excess);
      } else if (dbe_weightmode == 2) {
            // 5. Sample region uniformity — a clean background region's stdDev equals
            // the background noise level, so the ratio is ~1.0 at best. Penalise only
            // the excess above that: pure-noise regions score 1.0 and the factor falls
            // off as structure adds variance.
            const noiseSigma = (imageStats && imageStats.bgNoise > 1e-10)
                                    ? imageStats.bgNoise
                                    : ((imageStats && imageStats.sigma > 1e-10) ? imageStats.sigma : 1e-4);
            const excess = Math.max(0, regionStats.stdDev / noiseSigma - 1.0);
            var uniformityFactor = Math.exp(-2.0 * excess);
      }
      weight *= uniformityFactor;

      if (firstSample) {
            // First region, print header row
            console.writeln("x y ch - median mean stdDev - snrFactor outlierFactor uniformityFactor edgeFactor - Weight");
      }
      if (weight >= this.par.dbe_min_weight.val) {
            var weight_ok = " *";
      } else {
            var weight_ok = "";
      }
      // Print region information formatted to fixed lengths
      console.writeln(region.x + " " + region.y + " " + channel + " - " + 
                      regionStats.median.toFixed(4) + " " + regionStats.mean.toFixed(4) + " " + regionStats.stdDev.toFixed(4) + " - " + 
                      snrFactor.toFixed(4) + " " + outlierFactor.toFixed(4) + " " + 
                      uniformityFactor.toFixed(4) + " " + edgeFactor.toFixed(4) + " - " + 
                      weight.toFixed(4) + weight_ok);

      return weight;
}

findDBEsamples(w)
{
      var image = w.mainView.image;
      var nfail_hi = 0, nfail_lo = 0, nfail_sd = 0;

      console.writeln("Finding DBE samples in " + w.mainView.id);

      // Get image dimensions
      var width = image.width;
      var height = image.height;

      console.writeln("Calculate image stats...");
      console.flush();

      var imageStats = this.calculateImageStats(w);

      // Compute tile dimensions first so window size can be scaled accordingly
      var tile_x_size = Math.floor(width / this.par.dbe_samples_per_row.val);
      var tile_y_size = Math.floor(height / this.par.dbe_samples_per_row.val);
      var windowSize = Math.max(25, Math.floor(Math.min(tile_x_size, tile_y_size) / 15));

      console.writeln("Find sample regions, window size " + windowSize + "...");
      console.flush();

      // Array to store background regions
      var backgroundRegions = [];

      // Iterate over the image with the defined window size
      var nchecked = 0;
      var stepsize = 10;
      var tileNumber = 0;
      var print_x = Math.floor(tile_x_size / 2);
      var print_y = Math.floor(tile_y_size / 2);
      var tiles_excluded = 0;
      var scaled_exclusion_areas = this.util.getScaledExclusionAreas(this.global.exclusion_areas, w);
      var polygons = scaled_exclusion_areas.polygons;
      /* Rect is not a JavaScript object and creating a new one for every checked
         position is very slow to clean up with big images. We create the Rect
         only once and move it to the current position.
       */
      var rect = new Rect(0, 0, windowSize, windowSize);
      for (var y = windowSize, cnt = 0; y < height - 2 * windowSize - 1; y += stepsize, cnt++) {
            for (var x = windowSize; x < width - 2 * windowSize - 1; x += stepsize) {
                  if (polygons.length > 0) {
                        // Check if some part of the tile is inside the exclusion area
                        if (this.isPointExcluded(x, y, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x, y + windowSize, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x + windowSize, y, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                        if (this.isPointExcluded(x + windowSize, y + windowSize, polygons)) {
                              tiles_excluded++;
                              continue;
                        }
                  }
                  
                  rect.moveTo(x, y);

                  var windowMedian = image.median(rect);
                  var windowStdDev = image.stdDev(rect);

                  // Check if the window meets the background criteria.
                  // Maybe too restrictive:Upper bound requires candidate to be noticeably below global median (not just below it).
                  //                       windowMedian < imageStats.median - 0.3 * imageStats.sigma
                  // Updated to use
                  //                       medianSE = 1.25 * imageStats.sigma / windowSize;   // sqrt(windowSize²)
                  // Lower bound uses 3*sigma (MAD-based) to include dark corners of vignetted linear images.
                  // stdDev check uses robust MAD-sigma rather than global stdDev which is inflated by stars/nebula.
                  var medianSE = 1.25 * imageStats.sigma / windowSize;   // sqrt(windowSize²)
                  var ok_hi = windowMedian < imageStats.median + 2 * medianSE;
                  var ok_lo = windowMedian > imageStats.median - 3 * imageStats.sigma;
                  var ok_sd = windowStdDev < 1.5 * imageStats.sigma;
                  if (ok_hi && ok_lo && ok_sd) {
                        backgroundRegions.push({x: x, y: y, median: windowMedian, stdDev: windowStdDev, size: windowSize});
                  } else {
                        if (!ok_hi) nfail_hi++;
                        if (!ok_lo) nfail_lo++;
                        if (!ok_sd) nfail_sd++;
                  }
                  nchecked++;
                  if (x > print_x && y > print_y) {
                        console.writeln("Tile " + tileNumber + ", x " + x + ", y " + y + ", median " + windowMedian + ", std dev " + windowStdDev +
                                        ", sample regions found " + backgroundRegions.length + "/" + nchecked);
                        console.flush();
                        print_x += tile_x_size;
                        tileNumber++;
                  }      
            }
            if (y > print_y) {
                  print_y += tile_y_size;
                  print_x = Math.floor(tile_x_size / 2);
            }
            if (cnt % 10 == 0) {
                  this.checkCancel();
                  CoreApplication.processEvents();
                  this.util.runGarbageCollection();
            }
      }
      console.writeln("Total sample regions found: " + backgroundRegions.length + ", Total regions checked: " + nchecked + ", Total tiles excluded: " + tiles_excluded);
      console.writeln("nfail_hi=" + nfail_hi + " nfail_lo=" + nfail_lo + " nfail_sd=" + nfail_sd + " tiles_excluded=" + tiles_excluded + " backgroundRegions=" + backgroundRegions.length + " nchecked=" + nchecked);
      console.writeln("imageStats.median=" + imageStats.median + " imageStats.sigma=" + imageStats.sigma + " imageStats.stdDev=" + imageStats.stdDev + " imageStats.mad=" + imageStats.mad);

      // Split the image to tiles and pick one area from backgroundRegions 
      // for each tile
      console.writeln("Splitting image to " + this.par.dbe_samples_per_row.val + "x" + this.par.dbe_samples_per_row.val + " tiles and picking samples...");
      console.writeln("Image width " + width + ", height " + height);
      console.writeln("Tile width " + tile_x_size + ", height " + tile_y_size);
      var selectedRegions = [];
      var tileNumber = 0;
      var linesX = [];
      var linesY = [];
      for (var y = 0; y < height - tile_y_size / 2; y += tile_y_size) {
            if (y > 0) {
                  linesY.push(y);
            }
            for (var x = 0; x < width - tile_x_size / 2; x += tile_x_size) {
                  // console.writeln("Tile " + tileNumber + ", x " + x + ", y " + y + ", x1 " + (x + tile_x_size) + ", y1 " + (y + tile_y_size));
                  this.findSampleFromTile(tileNumber, x, y, tile_x_size, tile_y_size, backgroundRegions, selectedRegions);
                  if (y == 0 && x > 0) {
                        linesX.push(x);
                  }
                  tileNumber++;
            }
            this.checkCancel();
            CoreApplication.processEvents();
            this.util.runGarbageCollection();
      }
      console.writeln("selectedRegions after tiling: " + selectedRegions.length + " of " + tileNumber + " tiles");
      // Cross-tile outlier rejection: one-sided sigma-clip to remove tiles whose sample
      // is brighter than the rest of the selected set (faint nebula / star field contamination).
      // Only reject upward outliers; dark tiles are always valid background candidates.
      if (selectedRegions.length >= 4) {
            var setMedians = selectedRegions.map(function(r) { return r.median; }).sort(function(a, b) { return a - b; });
            var setMedian = setMedians[Math.floor(setMedians.length / 2)];
            var deviations = setMedians.map(function(v) { return Math.abs(v - setMedian); }).sort(function(a, b) { return a - b; });
            var setMAD = deviations[Math.floor(deviations.length / 2)];
            var setSigma = setMAD * 1.4826;
            var brightThreshold = setMedian + 2.0 * setSigma;
            var filtered = selectedRegions.filter(function(r) { return r.median <= brightThreshold; });
            if (filtered.length >= Math.ceil(selectedRegions.length * 0.6)) {
                  console.writeln("findDBEsamples:Cross-tile outlier rejection: removed " + (selectedRegions.length - filtered.length) +
                                  " of " + selectedRegions.length + " samples (threshold " + brightThreshold.toFixed(6) + ")");
                  selectedRegions = filtered;
            } else {
                  console.writeln("findDBEsamples:Cross-tile outlier rejection skipped: would remove too many samples (" +
                                  (selectedRegions.length - filtered.length) + "/" + selectedRegions.length + ")");
            }
      }

      var dbe_weightmode = this.getDBEweightMode();

      if (dbe_weightmode == 2) {
            // Reference noise level for the uniformity factor: the median stdDev of
            // the selected regions themselves. imageStats.sigma is a whole-frame MAD
            // and is inflated by structure, so regions that are pure background sit
            // below it and the uniformity term saturates at 1.0 for all of them.
            var bgNoise = imageStats.sigma;
            if (selectedRegions.length > 0) {
                  var sds = selectedRegions.map(function(r) { return r.stdDev; })
                                          .sort(function(a, b) { return a - b; });
                  var medSd = sds[Math.floor(sds.length / 2)];
                  if (medSd > 1e-10) {
                        bgNoise = medSd;
                  }
            }
            imageStats.bgNoise = bgNoise;
            console.writeln("findDBEsamples:background noise reference " + bgNoise.toFixed(8) +
                        " (imageStats.sigma " + imageStats.sigma.toFixed(8) + ")");
      }
      if (selectedRegions.length > 0) {
            console.writeln("findDBEsamples:Selected Background Regions Found: " + selectedRegions.length);

            // Channel based values
            var channelStats = [];
            var wholeImageRect = new Rect(0);
            for (var j = 0; j < image.numberOfChannels; j++) {
                  channelStats[j] = {
                        median: image.median(wholeImageRect, j, j),
                        stdDev: image.stdDev(wholeImageRect, j, j)
                  };
                  console.writeln("findDBEsamples:Channel " + j + ", median " + channelStats[j].median + ", std dev " + channelStats[j].stdDev);
            }
            CoreApplication.processEvents();
            // Sort selected regions by x and y coordinates
            selectedRegions.sort(function(a, b) {
                  return a.x - b.x || a.y - b.y;
            });
            // Create data and sample point for DBE
            // x, y, z0, w0, z1, w1, z2, w2O
            var data = [];
            // x, y, radius, symmetries, axialCount, isFixed, z0, w0, z1, w1, z2, w2
            var samples = [];
            var firstSample = true;
            // Reuse the same Rect for all regions, see comments above
            var sampleRect = new Rect(0);
            CoreApplication.processEvents();
            for (var i = 0; i < selectedRegions.length; i++) {
                  var region = selectedRegions[i];
                  var datarow = [ region.x / width, region.y / height ];      // Normalize x and y to [0, 1]
                  var samplerow = [ Math.floor(region.x + region.size / 2), Math.floor(region.y + region.size / 2) ];   // x, y
                  samplerow.push(Math.floor(region.size / 2), 0, 6, 0);       // radius, symmetries, axialCount, isFixed
                  sampleRect.x0 = region.x;
                  sampleRect.y0 = region.y;
                  sampleRect.x1 = region.x + region.size;
                  sampleRect.y1 = region.y + region.size;
                  var min_weight_ok_count = 0;
                  for (var j = 0; j < image.numberOfChannels; j++) {
                        var regionStats = {
                              mean: image.mean(sampleRect, j, j),
                              median: image.median(sampleRect, j, j),
                              stdDev: image.stdDev(sampleRect, j, j)
                        };
                        var sampleWeight = this.calculateOptimalWeight(image, region, j, channelStats[j], regionStats, firstSample, imageStats, dbe_weightmode);
                        firstSample = false;
                        // Check if minimum weight is reached
                        if (sampleWeight >= this.par.dbe_min_weight.val) {
                              min_weight_ok_count++;
                        }
                        datarow.push(regionStats.mean, sampleWeight);    // z, w — 2 values per channel
                        samplerow.push(regionStats.mean, sampleWeight);  // z, w — 2 values per channel
                  }
                  // DBE data format always requires 3 channel pairs (z0,w0,z1,w1,z2,w2); pad unused channels with zeros
                  while (datarow.length < 8) {
                        datarow.push(0, 0);
                  }
                  while (samplerow.length < 12) {
                        samplerow.push(0, 0);
                  }
                  // console.writeln("findDBEsamples:Data row: " + datarow.toSource() + ", Sample row: " + samplerow.toSource());
                  // Check if minimum weight is reached for aby channel
                  if (min_weight_ok_count == 0) {
                        console.writeln("findDBEsamples:Minimum weight not reached for any channel, skipping this sample.");
                        console.writeln("reject: mean=" + regionStats.mean.toFixed(8) +
                              " offset_sigma=" + ((regionStats.mean - imageStats.median)/imageStats.sigma).toFixed(2) +
                              " weight=" + sampleWeight.toFixed(4) +
                              " min=" + this.par.dbe_min_weight.val);
                        continue;
                  }
                  data.push(datarow);
                  samples.push(samplerow);
                  CoreApplication.processEvents();
            }

            if (data.length == 0) {
                  console.writeln("findDBEsamples:No samples found matching the criteria in image " + w.mainView.id + ", consider lowering minimum sample weight.");
                  return null;
            }

            console.writeln("findDBEsamples:Total samples accepted: " + data.length + ", Total samples rejected: " + (selectedRegions.length - data.length));

            // Optionally, highlight the found regions on the image
            // Draw regions
            if (this.gui) {
                  console.writeln("findDBEsamples:Highlighting background region");

                  var bw_id = this.util.ensure_win_prefix(w.mainView.id + "_DBEsamples");
                  console.writeln("findDBEsamples:create new " + bw_id + " window for visualizing samples");
                  var bw = this.util.forceCopyWindow(w, bw_id);
      
                  var bitmap = this.util.createEmptyBitmap(width, height, 0x00C0C0C0);  // transparent background
                  var graphics = new Graphics(bitmap);
                  graphics.pen = new Pen(0xFFFFFFFF, 4);
                  graphics.transparentBackground = true;

                  // Draw lines for region boundaries
                  for (var i = 0; i < linesX.length; i++) {
                        var x = linesX[i];
                        graphics.drawLine(x, 0, x, height);
                  }
                  for (var i = 0; i < linesY.length; i++) {
                        var y = linesY[i];
                        graphics.drawLine(0, y, width, y);
                  }
                  // Draw select points
                  graphics.pen = new Pen(0xFFFF0000, 4);
                  for (var i = 0; i < selectedRegions.length; i++) {
                        var region = selectedRegions[i];
                        var x = region.x;
                        var y = region.y;

                        // Create a rectangle
                        graphics.drawRect(x, y, x + windowSize, y + windowSize);
                  }
                  if (this.global.exclusion_areas.polygons.length > 0) {
                        // Draw exclusion areas
                        graphics.pen = new Pen(0xFF00FF00, 4);
                        for (var i = 0; i < this.global.exclusion_areas.polygons.length; i++) {
                              var exclusion_area = this.global.exclusion_areas.polygons[i];
                              for (var j = 1; j < exclusion_area.length; j++) {
                                    var x = exclusion_area[j].x;
                                    var y = exclusion_area[j].y;
                                    var x1 = exclusion_area[j - 1].x;
                                    var y1 = exclusion_area[j - 1].y;
                                    graphics.drawLine(x, y, x1, y1);
                              }
                        }
                  }
                  graphics.end();

                  bw.mainView.beginProcess(UndoFlag.NoSwapFile);
                  bw.mainView.image.blend(bitmap);
                  bw.mainView.endProcess();
                  this.iconized_image_ids.push(bw_id);

                  bitmap.clear();

                  if (0 && !this.util.findKeywordName(w, "AutoIntegrateNonLinear") && this.imageIsLinear(w, imageStats.median, imageStats.stdDev)) {
                        // Autostretch for the convenience of the user
                        // For now keep original forat so pixel values are not changed
                        this.applyAutoSTF(
                              bw.mainView,
                              this.global.DEFAULT_AUTOSTRETCH_SCLIP,
                              this.global.DEFAULT_AUTOSTRETCH_TBGND,
                              false,
                              false);
                  }
            }

            this.engine_end_process(null, w, "findDBEsamples");

            return { data: data, samples: samples, radius: Math.floor(windowSize / 2) };

      } else {
            this.util.addCriticalStatus("findDBEsamples:No selected background regions found matching the criteria in image " + w.mainView.id);
            return null;
      }
}

runDBE(imgWin, replaceTarget, postfix, skip_flowchart)
{
      this.util.addProcessingStepAndStatusInfo("Dynamic background extraction on " + imgWin.mainView.id);

      if (skip_flowchart) {
            var node = null;
      } else {
            var node = this.flowchart.flowchartOperation("DBE");
      }

      if (this.global.get_flowchart_data) {
            return imgWin.mainView.id;
      }

      if (replaceTarget) {
            this.util.addProcessingStepAndStatusInfo("Run DBE on image " + imgWin.mainView.id);
            var GC_id = imgWin.mainView.id;
      } else {
            var GC_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(imgWin.mainView.id, ["_map", "_combined"], postfix));
            this.util.addProcessingStepAndStatusInfo("Run DBE from image " + imgWin.mainView.id + ", target image " + GC_id);
            imgWin = this.util.copyWindowEx(imgWin, GC_id, true);
      }

      if (imgWin.mainView.image.numberOfChannels > 1 && this.par.dbe_use_background_neutralization.val) {
            // Run background neutralization before DBE
            this.runBackgroundNeutralization(imgWin, false, true);
      }

      if (this.par.dbe_use_abe.val) {
            // Run ABE before DBE
            this.runABEex(imgWin, true, "", true, 1, this.par.dbe_normalize.val, 'Subtraction');
      }

      var samples = this.findDBEsamples(imgWin);
      if (samples == null) {
            this.util.addCriticalStatus("DBE: No samples found matching the criteria in image " + imgWin.mainView.id);
            this.engine_end_process(node, imgWin, "DBE");
            return GC_id;
      }

      if (samples.data.length < 3 || samples.samples.length < 3) {
            this.util.addCriticalStatus("DBE: Not enough samples found matching the criteria in image " + imgWin.mainView.id);
            this.engine_end_process(node, imgWin, "DBE");
            return GC_id;
      }


      this.runDBEprocess(imgWin, samples);

      this.engine_end_process(node, imgWin, "DBE");

      console.writeln("Dynamic background extraction completed.");

      return GC_id;
}

// Check if color calibration broke a channel that had data before. Returns the
// channel number or -1 if all channels are ok. A channel is broken if it became
// empty, fully saturated or has non-finite values.
findColorCalibrationBadChannel(original_image, image)
{
      var bad_channel = -1;
      for (var c = 0; c < image.numberOfChannels && bad_channel < 0; c++) {
            original_image.selectedChannel = c;
            image.selectedChannel = c;
            var original_max = original_image.maximum();
            var original_min = original_image.minimum();
            var max = image.maximum();
            var min = image.minimum();
            if (original_max > original_min
                && (!isFinite(max) || !isFinite(min) || max == min))
            {
                  console.writeln("findColorCalibrationBadChannel, channel " + c + ", original min " + original_min + " max " + original_max + ", new min " + min + " max " + max);
                  bad_channel = c;
            }
      }
      original_image.resetSelections();
      image.resetSelections();
      return bad_channel;
}

// If node is given, it is an already started flowchart operation that is used
// for ColorCalibration, used when ColorCalibration replaces failed Auto SPCC.
runColorCalibrationProcess(imgWin, roi, structureDetection = false, node = null)
{
      var txt = "ColorCalibration" + (this.util.findKeywordName(imgWin, "AutoIntegrateStars") ? ":stars" : "");
      if (node) {
            node.txt = txt;
            node.auto = true;
      } else {
            node = this.flowchart.flowchartOperation(txt);
      }
      if (this.global.get_flowchart_data) {
            return;
      }

      try {
            this.util.addProcessingStepAndStatusInfo("Color calibration on " + imgWin.mainView.id + " using ColorCalibration process");

            var P = new ColorCalibration;
            if (roi) {
                  console.writeln("Color calibration using background region at " + roi.x0 + ", " + roi.y0 + ", " + roi.x1 + ", " + roi.y1);
                  P.backgroundUseROI = true;
                  P.backgroundROIX0 = roi.x0;
                  P.backgroundROIY0 = roi.y0;
                  P.backgroundROIX1 = roi.x1;
                  P.backgroundROIY1 = roi.y1;
            }
            if (structureDetection) {
                  console.writeln("Color calibration using structure detection for white reference");
                  P.structureDetection = true;
            }

            // Keep a copy so we can restore the image if color calibration fails
            var original_image = new Image(imgWin.mainView.image);

            imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

            P.executeOn(imgWin.mainView, false);

            imgWin.mainView.endProcess();

            var bad_channel = this.findColorCalibrationBadChannel(original_image, imgWin.mainView.image);
            if (bad_channel >= 0) {
                  // A zero white reference in a channel gives an infinite white balance
                  // factor and the channel becomes empty, for example with narrowband
                  // images in the nonlinear phase
                  imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);
                  imgWin.mainView.image.assign(original_image);
                  imgWin.mainView.endProcess();
                  this.util.addCriticalStatus("ColorCalibration failed on channel " + bad_channel + " of " + imgWin.mainView.id + ", color calibration was not done");
            }
            original_image.free();

            this.printAndSaveProcessValues(P, "", imgWin.mainView.id);
            this.engine_end_process(node, imgWin, "ColorCalibration");

            this.guiUpdatePreviewId(imgWin.mainView.id);

      } catch(err) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.criticalln("Color calibration failed");
            console.criticalln(err);
            console.criticalln("Maybe filter files or file format were not recognized correctly");
            this.util.throwFatalError("Color calibration failed");
      }
}

// Run SPCC on image. Returns true if SPCC was run. With Auto selected SPCC a failure
// returns false so ColorCalibration can be used instead, otherwise a failure stops
// processing. With Auto selected SPCC the flowchart operation is named Auto color
// calibration until we know if SPCC succeeds. On failure the operation is left open
// in this.auto_spcc_failed_node for the ColorCalibration that replaces SPCC.
runSPCC(imgWin, phase)
{
      var auto_spcc = this.isAutoSPCC();
      var stars_txt = this.util.findKeywordName(imgWin, "AutoIntegrateStars") ? ":stars" : "";
      var node = this.flowchart.flowchartOperation((auto_spcc ? this.autoColorCalibrationName : "SpectrophotometricColorCalibration") + stars_txt);
      if (this.global.get_flowchart_data) {
            return true;
      }
      var processing_state = this.global.is_processing;
      var err_txt = null;
      try {
            this.util.addProcessingStepAndStatusInfo("Color calibration on " + imgWin.mainView.id + " using SpectrophotometricColorCalibration process");

            console.writeln("Image metadata:");
            if (this.global.pixinsight_version_num >= 1080902) {
                  console.writeln(imgWin.astrometricSolutionSummary());
            }

            var P = new SpectrophotometricColorCalibration;

            /* Need to initialize thse since at least filters are empty of not set here.
                  */
            P.applyCalibration = true;
            P.narrowbandMode = this.spcc_params.narrowband_mode;
            P.narrowbandOptimizeStars = false;
            if (this.spcc_params.white_reference == "Average Spiral Galaxy") {
                  P.whiteReferenceSpectrum = "200.5,0.0715066,201.5,0.0689827,202.5,0.0720216,203.5,0.0685511,204.5,0.0712370,205.5,0.0680646,206.5,0.0683024,207.4,0.0729174,207.8,0.0702124,208.5,0.0727025,209.5,0.0688880,210.5,0.0690528,211.5,0.0697566,212.5,0.0705508,213.5,0.0654581,214.5,0.0676317,215.5,0.0699038,216.5,0.0674922,217.5,0.0668344,218.5,0.0661763,219.5,0.0690803,220.5,0.0670864,221.5,0.0635644,222.5,0.0619833,223.5,0.0668687,224.5,0.0640725,225.5,0.0614358,226.5,0.0628698,227.5,0.0649014,228.5,0.0673391,229.5,0.0638038,230.5,0.0643234,231.5,0.0614849,232.5,0.0493110,233.5,0.0574873,234.5,0.0555616,235.5,0.0609369,236.5,0.0557384,237.5,0.0578991,238.5,0.0536321,239.5,0.0575370,240.5,0.0555389,241.5,0.0571506,242.5,0.0615309,243.5,0.0595363,244.5,0.0634798,245.5,0.0628886,246.5,0.0622975,247.5,0.0600475,248.5,0.0608933,249.5,0.0580972,250.5,0.0653082,251.3,0.0576207,251.8,0.0588533,252.5,0.0566401,253.5,0.0582714,254.5,0.0575809,255.5,0.0633762,256.5,0.0610093,257.5,0.0652874,258.5,0.0642648,259.5,0.0632596,260.5,0.0609384,261.5,0.0600490,262.5,0.0636409,263.5,0.0682040,264.5,0.0754600,265.5,0.0806341,266.5,0.0699754,267.5,0.0739405,268.5,0.0755243,269.5,0.0697483,270.5,0.0736132,271.5,0.0678854,272.5,0.0663086,273.5,0.0709825,274.5,0.0602999,275.5,0.0630128,276.5,0.0669431,277.5,0.0701399,278.5,0.0641577,279.5,0.0511231,280.5,0.0550197,281.5,0.0692974,282.5,0.0753517,283.5,0.0723537,284.5,0.0679725,285.5,0.0634174,286.5,0.0742486,287.5,0.0783316,288.5,0.0771108,289.5,0.0801337,291,0.0914252,293,0.0862422,295,0.0838485,297,0.0858467,299,0.0865643,301,0.0875161,303,0.0893837,305,0.0905257,307,0.0935800,309,0.0934870,311,0.0982195,313,0.0953176,315,0.0961554,317,0.0995933,319,0.0924967,321,0.0978345,323,0.0907337,325,0.1054383,327,0.1143168,329,0.1135342,331,0.1106139,333,0.1119505,335,0.1099062,337,0.0967928,339,0.1022504,341,0.1039447,343,0.1063681,345,0.1091599,347,0.1109753,349,0.1181664,351,0.1232860,353,0.1163073,355,0.1267769,357,0.1035215,359,0.1042786,361,0.1176823,363,0.1219479,364,0.1250342,365,0.1363934,367,0.1407033,369,0.1288466,371,0.1379791,373,0.1127623,375,0.1318217,377,0.1528880,379,0.1670432,381,0.1727864,383,0.1243124,385,0.1639393,387,0.1724457,389,0.1520460,391,0.2043430,393,0.1427526,395,0.1870668,397,0.1244026,399,0.2329267,401,0.2556144,403,0.2542109,405,0.2491356,407,0.2379803,409,0.2541684,411,0.2279309,413,0.2533629,415,0.2557223,417,0.2584198,419,0.2560216,421,0.2587210,423,0.2498130,425,0.2609755,427,0.2495886,429,0.2412927,431,0.2182856,433,0.2579985,435,0.2483036,437,0.2928112,439,0.2713431,441,0.2828921,443,0.2975108,445,0.3012513,447,0.3161393,449,0.3221464,451,0.3585586,453,0.3219299,455,0.3334392,457,0.3568741,459,0.3412296,461,0.3498501,463,0.3424920,465,0.3478877,467,0.3611478,469,0.3560448,471,0.3456585,473,0.3587672,475,0.3690553,477,0.3657369,479,0.3671625,481,0.3666357,483,0.3761265,485,0.3466382,487,0.3121751,489,0.3651561,491,0.3688824,493,0.3627420,495,0.3786295,497,0.3733906,499,0.3510300,501,0.3338136,503,0.3540298,505,0.3527861,507,0.3680833,509,0.3507047,511,0.3597249,513,0.3486136,515,0.3372089,517,0.3152444,519,0.3257755,521,0.3499922,523,0.3744245,525,0.3907778,527,0.3490228,529,0.3972061,531,0.4203442,533,0.3740999,535,0.4084084,537,0.4070036,539,0.3993480,541,0.3942389,543,0.4010466,545,0.4128880,547,0.4055525,549,0.4094232,551,0.4053814,553,0.4201633,555,0.4269231,557,0.4193749,559,0.4105311,561,0.4257824,563,0.4239540,565,0.4310873,567,0.4218358,569,0.4360353,571,0.4229342,573,0.4583894,575,0.4425389,577,0.4481210,579,0.4320856,581,0.4507180,583,0.4645862,585,0.4513373,587,0.4516404,589,0.4033701,591,0.4466167,593,0.4513267,595,0.4524209,597,0.4613319,599,0.4546841,601,0.4499895,603,0.4631190,605,0.4724762,607,0.4724962,609,0.4569794,611,0.4599737,613,0.4363290,615,0.4488329,617,0.4267759,619,0.4545143,621,0.4514890,623,0.4384229,625,0.4256613,627,0.4470943,629,0.4565981,631,0.4458333,633,0.4533333,635,0.4546457,637,0.4535446,639,0.4638791,641,0.4561002,643,0.4617287,645,0.4594083,647,0.4597119,649,0.4517238,651,0.4686735,653,0.4686423,655,0.4544898,657,0.4255737,659,0.4640177,661,0.4711876,663,0.4679153,665,0.4689913,667,0.4592265,669,0.4668144,671,0.4498947,673,0.4629239,675,0.4559567,677,0.4596584,679,0.4549789,681,0.4586439,683,0.4653622,685,0.4543475,687,0.4632128,689,0.4711164,691,0.4709973,693,0.4685415,695,0.4696455,697,0.4769241,699,0.4760169,701,0.4701294,703,0.4815669,705,0.4850302,707,0.4707895,709,0.4570604,711,0.4465777,713,0.4382957,715,0.4379654,717,0.4446168,719,0.4350767,721,0.4466714,723,0.4579113,725,0.4625222,727,0.4669903,729,0.4615551,731,0.4763299,733,0.4793147,735,0.4857778,737,0.4997366,739,0.4915129,741,0.4926212,743,0.5062475,745,0.5072637,747,0.5170334,749,0.5173594,751,0.5244106,753,0.5344788,755,0.5397524,757,0.5387203,759,0.5280215,761,0.5191969,763,0.5085395,765,0.4984095,767,0.4749347,769,0.4878839,771,0.4798119,773,0.4821991,775,0.4799906,777,0.4870453,779,0.4928744,781,0.4934236,783,0.4904677,785,0.4849491,787,0.4947343,789,0.4890020,791,0.4789132,793,0.4822390,795,0.4795733,797,0.4973323,799,0.4988779,801,0.5054210,803,0.5087054,805,0.5103235,807,0.5187602,809,0.5151330,811,0.5223530,813,0.5396030,815,0.5475528,817,0.5543915,819,0.5380259,821,0.5321401,823,0.5366753,825,0.5372011,827,0.5440262,829,0.5390591,831,0.5212784,833,0.5187033,835,0.5197124,837,0.5241092,839,0.5070799,841,0.5253056,843,0.5003658,845,0.4896143,847,0.4910508,849,0.4964088,851,0.4753377,853,0.4986498,855,0.4604553,857,0.5174022,859,0.5105171,861,0.5175606,863,0.5322153,865,0.5335880,867,0.4811849,869,0.5241390,871,0.5458069,873,0.5508025,875,0.5423946,877,0.5580108,879,0.5677047,881,0.5580099,883,0.5649928,885,0.5629494,887,0.5384574,889,0.5523318,891,0.5614248,893,0.5521309,895,0.5550786,897,0.5583751,899,0.5597844,901,0.5394855,903,0.5638478,905,0.5862635,907,0.5877920,909,0.5774965,911,0.5866240,913,0.5989106,915,0.5958623,917,0.5964975,919,0.6041389,921,0.5797449,923,0.5607401,925,0.5640816,927,0.5704267,929,0.5642119,931,0.5694372,933,0.5716141,935,0.5705180,937,0.5618458,939,0.5736730,941,0.5630236,943,0.5796418,945,0.5720721,947,0.5873186,949,0.5896322,951,0.5794164,953,0.5828271,955,0.5692468,957,0.5808756,959,0.5949017,961,0.5875516,963,0.5923656,965,0.5824188,967,0.5838008,969,0.5948942,971,0.5865689,973,0.5818128,975,0.5807992,977,0.5851036,979,0.5775164,981,0.5938626,983,0.5885816,985,0.5943664,987,0.5911885,989,0.5916490,991,0.5868101,993,0.5919505,995,0.5945270,997,0.5960248,999,0.5950870,1003,0.5948938,1007,0.5888742,1013,0.6006343,1017,0.5958836,1022,0.6004154,1028,0.6050616,1032,0.5995678,1038,0.5984462,1043,0.6035475,1048,0.5973678,1052,0.5940806,1058,0.5854267,1063,0.5827191,1068,0.5788137,1072,0.5843356,1078,0.5830553,1082,0.5762549,1087,0.5766769,1092,0.5759526,1098,0.5726978,1102,0.5718654,1108,0.5658845,1113,0.5661672,1117,0.5637793,1122,0.5660178,1128,0.5608876,1133,0.5622964,1138,0.5603359,1143,0.5563605,1147,0.5652205,1153,0.5656560,1157,0.5607483,1162,0.5540304,1167,0.5556068,1173,0.5604768,1177,0.5492890,1183,0.5464411,1187,0.5385652,1192,0.5489344,1198,0.5331419,1203,0.5451093,1207,0.5419047,1212,0.5443417,1218,0.5477119,1223,0.5460783,1227,0.5435469,1232,0.5413216,1237,0.5419156,1243,0.5360791,1248,0.5363784,1253,0.5330056,1258,0.5330475,1262,0.5312735,1267,0.5282075,1272,0.5301258,1278,0.5318302,1283,0.5143390,1288,0.5259125,1292,0.5214670,1298,0.5287547,1302,0.5231621,1308,0.5267800,1313,0.5167545,1318,0.5170787,1323,0.5186867,1328,0.5111090,1332,0.5122823,1338,0.5085013,1343,0.5118057,1347,0.5086671,1352,0.5063367,1357,0.5007655,1363,0.5001648,1367,0.5036531,1373,0.5066053,1377,0.5064235,1382,0.5083958,1388,0.5053201,1393,0.4855558,1397,0.4835752,1402,0.4799809,1408,0.4854351,1412,0.4802711,1418,0.4867642,1423,0.4831264,1428,0.4768633,1433,0.4864127,1438,0.4916220,1442,0.4807589,1448,0.4908799,1452,0.4878666,1457,0.4919060,1462,0.4832121,1467,0.4817380,1472,0.4788120,1477,0.4832511,1483,0.4873623,1488,0.4833546,1492,0.4970729,1498,0.4941945,1503,0.4882672,1507,0.4906435,1512,0.5011545,1517,0.5042579,1522,0.5053326,1528,0.5103188,1533,0.5104235,1537,0.5109443,1543,0.5088747,1548,0.5114602,1552,0.5078479,1557,0.4955375,1562,0.5020681,1567,0.5009384,1572,0.5130484,1578,0.4843262,1583,0.4878957,1587,0.4869790,1593,0.5039261,1598,0.4961504,1605,0.5016433,1615,0.5109383,1625,0.5010374,1635,0.5166810,1645,0.4997573,1655,0.5132085,1665,0.5045445,1675,0.5038381,1685,0.4979366,1695,0.5024966,1705,0.4946397,1715,0.4900714,1725,0.4820987,1735,0.4704836,1745,0.4675962,1755,0.4610580,1765,0.4542064,1775,0.4442880,1785,0.4394009,1795,0.4305704,1805,0.4214249,1815,0.4154385,1825,0.4121445,1835,0.4087068,1845,0.4004347,1855,0.3981439,1865,0.3898276,1875,0.3819086,1885,0.3837946,1895,0.3719080,1905,0.3783857,1915,0.3734775,1925,0.3706359,1935,0.3625896,1945,0.3552610,1955,0.3559292,1965,0.3516581,1975,0.3442642,1985,0.3424439,1995,0.3401458,2005,0.3400624,2015,0.3370426,2025,0.3310865,2035,0.3294150,2045,0.3300824,2055,0.3263510,2065,0.3238343,2075,0.3226433,2085,0.3196882,2095,0.3156795,2105,0.3170735,2115,0.3129192,2125,0.3107151,2135,0.3111934,2145,0.3083829,2155,0.3053164,2165,0.3011248,2175,0.2987932,2185,0.2973707,2195,0.2953015,2205,0.2894185,2215,0.2910636,2225,0.2855524,2235,0.2835412,2245,0.2813240,2255,0.2794243,2265,0.2746838,2275,0.2752567,2285,0.2700351,2295,0.2315953,2305,0.2464873,2315,0.2460988,2325,0.2138361,2335,0.2290047,2345,0.2216595,2355,0.1997312,2365,0.2151513,2375,0.2079374,2385,0.1903472,2395,0.2020694,2405,0.1988067,2415,0.1834113,2425,0.1912983,2435,0.1873909,2445,0.1783537,2455,0.1759682,2465,0.1784857,2475,0.1715942,2485,0.1573562,2495,0.1568707,2505,0.1598265";
                  P.whiteReferenceName = "Average Spiral Galaxy";
            } else if (this.spcc_params.white_reference == "Photon Flux") {
                  P.whiteReferenceSpectrum = "1,1.0,500,1.0,1000,1.0,1500,1.0,2000,1.0,2500,1.0";
                  P.whiteReferenceName = "Photon Flux";
            } else {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("Unknown SPCC white reference " + this.spcc_params.white_reference);
            }
            console.writeln("SpectrophotometricColorCalibration white reference " + P.whiteReferenceName);
            this.setSpectrophotometricFilterCurves(P, imgWin);
            P.redFilterWavelength = this.spcc_params.wavelengths[0];         // 656.3;
            P.redFilterBandwidth = this.spcc_params.bandhwidths[0];          // 3.0;
            P.greenFilterWavelength = this.spcc_params.wavelengths[1];       // 500.7;
            P.greenFilterBandwidth = this.spcc_params.bandhwidths[1];        // 3.0;
            P.blueFilterWavelength = this.spcc_params.wavelengths[2];        // 500.7;
            P.blueFilterBandwidth = this.spcc_params.bandhwidths[2];         // 3.0;
            P.broadbandIntegrationStepSize = 0.50;
            P.narrowbandIntegrationSteps = 10;
            // catalogId not set: the process default uses the most recent installed Gaia /SP release (DR4/SP, else DR3/SP)
            var limit_magnitude = this.getSPCCLimitMagnitude();
            if (limit_magnitude == null) {
                  console.writeln("SpectrophotometricColorCalibration using Auto limit magnitude.");
                  P.limitMagnitude = 12.00;
                  P.autoLimitMagnitude = true;
            } else {
                  P.autoLimitMagnitude = false;
                  P.limitMagnitude = limit_magnitude;
                  if (P.limitMagnitude > 30) {
                        console.writeln("SpectrophotometricColorCalibration adjusting limit magnitude from " + P.limitMagnitude  + " to 30.");
                        P.limitMagnitude = 30;
                  }
                  console.writeln("SpectrophotometricColorCalibration using limit magnitude " + P.limitMagnitude);
            }
            P.targetSourceCount = 8000;
            P.psfStructureLayers = this.par.spcc_detection_scales.val;
            P.saturationThreshold = this.par.spcc_saturation_threshold.val;
            P.saturationRelative = true;
            P.saturationShrinkFactor = 0.10;
            P.psfNoiseLayers = this.par.spcc_noise_scales.val;
            P.psfHotPixelFilterRadius = 1;
            P.psfNoiseReductionFilterRadius = 0;
            P.psfMinStructureSize = this.par.spcc_min_struct_size.val;
            P.psfMinSNR = this.par.spcc_min_SNR.val;
            P.psfAllowClusteredSources = true;
            P.psfType = SpectrophotometricColorCalibration.PSFType_Auto;
            P.psfGrowth = 1.25;
            P.psfMaxStars = 24576;
            P.psfSearchTolerance = 4.00;
            P.psfChannelSearchTolerance = 2.00;
            P.neutralizeBackground = this.par.spcc_background_neutralization.val;
            P.backgroundReferenceViewId = "";
            P.backgroundLow = -2.80;
            P.backgroundHigh = 2.00;
            P.backgroundUseROI = false;
            P.backgroundROIX0 = 0;
            P.backgroundROIY0 = 0;
            P.backgroundROIX1 = 0;
            P.backgroundROIY1 = 0;
            P.generateGraphs = false;
            P.generateStarMaps = false;
            P.generateTextFiles = false;
            P.outputDirectory = "";
            
            if (!P.executeOn(imgWin.mainView)) {
                  err_txt = "SpectrophotometricColorCalibration returned failure";
            }
      } catch(err) {
            if (this.global.is_processing != processing_state) {
                  // Fatal error or cancel from throwFatalError, for example invalid settings
                  throw err;
            }
            err_txt = err.toString();
      }

      if (err_txt != null) {
            console.criticalln("SpectrophotometricColorCalibration failed");
            console.criticalln(err_txt);
            if (auto_spcc) {
                  this.auto_spcc_failed_node = node;
                  return false;
            }
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            console.noteln("You can try adjusting SpectophotometricColorCalibration parameters and rerun the script.");
            this.util.throwFatalError("SpectrophotometricColorCalibration failed");
      }

      if (node) {
            node.txt = "SpectrophotometricColorCalibration" + stars_txt;
            node.auto = auto_spcc;
      }
      this.printAndSaveProcessValues(P, "", imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "SpectrophotometricColorCalibration");

      this.guiUpdatePreviewId(imgWin.mainView.id);

      this.util.setFITSKeyword(imgWin, "AutoSPCC", "true", "Spectrophotometric Color Calibration was done by AutoIntegrate");

      return true;
}

runColorCalibration(imgWin, phase, is_RGB = false)
{
      if (this.checkRGBfilters(imgWin)) {
            console.writeln("We have RGB filters, run color calibration as RGB image");
            is_RGB = true;
      }

      this.mapSPCCAutoNarrowband(is_RGB);

      console.writeln("runColorCalibration on " + imgWin.mainView.id + " in phase " + phase);
      console.writeln("process_narrowband: " + this.process_narrowband + ", narrowband_mode: " + this.spcc_params.narrowband_mode + ", color_calibration_narrowband: " + this.par.color_calibration_narrowband.val);
      // check for correct phase values
      if (phase != 'linear' && phase != 'nonlinear') {
            this.util.throwFatalError("Incorrect phase value " + phase);
      }

      if (!is_RGB && this.process_narrowband && !(this.spcc_params.narrowband_mode || this.par.color_calibration_narrowband.val)) {
            this.util.addProcessingStep("No color calibration for narrowband");
            return;
      }
      if (this.par.skip_color_calibration.val) {
            this.util.addProcessingStep("Color calibration was disabled");
            return;
      }
      if (this.par.color_calibration_time.val == phase) {
            var run_colorcalibration = true;
      } else if (this.par.color_calibration_time.val == 'auto' && !this.par.use_spcc.val) {
            // var run_colorcalibration = (phase == 'linear'); Seem to get better results when run twice
            var run_colorcalibration = true;
      } else if (this.par.color_calibration_time.val == 'both') {
            var run_colorcalibration = true;
      } else {
            var run_colorcalibration = false;
      }
      if (run_colorcalibration) {
            /* Use ColorCalibration.
             */ 
            this.runColorCalibrationProcess(imgWin);
      }
      if (this.par.use_spcc.val && phase == 'linear') {
            /* Use SPCC. SPCC is run only in linear phase.
             */
            if (!this.runSPCC(imgWin, phase)) {
                  // Auto selected SPCC failed, use ColorCalibration instead in
                  // the same flowchart operation
                  this.autoSPCCFallback("SPCC failed");
                  this.runColorCalibrationProcess(imgWin, null, false, this.auto_spcc_failed_node);
                  this.auto_spcc_failed_node = null;
            }
      }
}

// This is not used but kept here for possible future use.
runColorSaturation(imgWin, maskWin)
{
      this.util.addProcessingStepAndStatusInfo("Color saturation on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id);
      var node = this.flowchart.flowchartOperation("ColorSaturation");
      if (this.global.get_flowchart_data) {
            return;
      }
      var P = new ColorSaturation;
      P.HS = [ // x, y
            [0.00000, 0.43636],
            [0.12661, -0.10909],
            [0.27390, -0.63636],
            [0.42377, -0.74545],
            [0.52196, -0.32727],
            [0.63566, 0.56364],
            [0.76744, 1.29091],
            [1.00000, 0.76364]
      ];

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      /* Saturate only light parts of the image. */
      this.setMaskChecked(imgWin, maskWin);
      imgWin.maskInverted = false;
      
      P.executeOn(imgWin.mainView, false);

      imgWin.removeMask();

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "colorsaturation", imgWin.mainView.id);
      this.engine_end_process(node);

      this.guiUpdatePreviewWin(imgWin);
}

runCurvesTransformationSaturation(imgWin, maskWin, increase = true)
{
      if (!increase) {
            maskWin = null; // No mask when decreasing saturation
      }

      if (maskWin == null) {
            this.util.addProcessingStepAndStatusInfo("Curves transformation for saturation on " + imgWin.mainView.id);
      } else {
            this.util.addProcessingStepAndStatusInfo("Curves transformation for saturation on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id);
      }
      var node = this.flowchart.flowchartOperation("CurvesTransformation:saturation");
      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new CurvesTransformation;
      if (increase) {
            P.S = [ // x, y
                  [0.00000, 0.00000],
                  [0.68734, 0.83204],
                  [1.00000, 1.00000]
            ];
      } else {
            P.S = [ // x, y
                  [0.00000, 0.00000],
                  [0.49261, 0.41734],
                  [1.00000, 1.00000]
            ];
      }

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (maskWin != null) {
            /* Saturate only light parts of the image. */
            this.setMaskChecked(imgWin, maskWin);
            imgWin.maskInverted = false;
      }
      
      P.executeOn(imgWin.mainView, false);

      if (maskWin != null) {
            imgWin.removeMask();
      }

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "saturation", imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "CurvesTransformation:saturation");

      this.guiUpdatePreviewWin(imgWin);
}

runCurvesTransformationChrominance(imgWin, maskWin, increase = true)
{
      if (!increase) {
            maskWin = null; // No mask when decreasing saturation
      }
      if (maskWin == null) {
            this.util.addProcessingStepAndStatusInfo("Curves transformation for chrominance  on " + imgWin.mainView.id);
      } else {
            this.util.addProcessingStepAndStatusInfo("Curves transformation for chrominance on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id);
      }
      var node = this.flowchart.flowchartOperation("CurvesTransformation:chrominance");
      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new CurvesTransformation;
      if (increase) {
            P.c = [ // x, y
                  [0.00000, 0.00000],
                  [0.48604, 0.51200],
                  [1.00000, 1.00000]
            ];
      } else {
            P.c = [ // x, y
                  [0.00000, 0.00000],
                  [0.51396, 0.4880],
                  [1.00000, 1.00000]
            ];
      }
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (maskWin != null) {
            /* Apply chrominance only light parts of the image. */
            this.setMaskChecked(imgWin, maskWin);
            imgWin.maskInverted = false;
      }
      
      P.executeOn(imgWin.mainView, false);

      if (maskWin != null) {
            imgWin.removeMask();
      }

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "chrominance", imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "CurvesTransformation:chrominance");

      this.guiUpdatePreviewWin(imgWin);
}

increaseSaturation(imgWin, maskWin)
{
      if (this.par.use_chrominance.val) {
            this.runCurvesTransformationChrominance(imgWin, maskWin);
      } else {
            this.runCurvesTransformationSaturation(imgWin, maskWin);
      }
}

decreaseSaturation(imgWin, maskWin)
{
      if (this.par.use_chrominance.val) {
            this.runCurvesTransformationChrominance(imgWin, maskWin, false);
      } else {
            this.runCurvesTransformationSaturation(imgWin, maskWin, false);
      }
}

// Replace last occurance of oldtxt to newtxt in str.
// If oldtxt is not found then return str + _ + newtxt.
replaceLastString(str, oldtxt, newtxt)
{
      var lstidx = str.lastIndexOf(oldtxt);
      if (lstidx == -1) {
            return str + "-" + newtxt;
      }
      return str.substring(0, lstidx) + newtxt + str.substring(lstidx + oldtxt.length);
}

runLRGBCombination(RGB_id, L_id)
{
      console.writeln("runLRGBCombination using " + RGB_id + " and " + L_id );

      if (this.par.LRGBCombination_linearfit.val) {
            console.writeln("Linear fit of " + RGB_id + " and luminance image " + L_id);
            var referenceWin = this.util.forceCopyWindow(
                                    ImageWindow.windowById(RGB_id), 
                                    this.util.ensure_win_prefix(RGB_id + "GrayScale"));
            this.convert_to_grayscale(referenceWin);
            this.linearFitImage(referenceWin.mainView.id, L_id, true, "L");
            referenceWin.forceClose();
      }

      var targetWin = this.util.copyWindow(
                        ImageWindow.windowById(RGB_id), 
                        this.util.ensure_win_prefix(this.replaceLastString(RGB_id, "RGB", "LRGB")));
      var RGBimgView = targetWin.mainView;
      this.util.addProcessingStepAndStatusInfo("LRGB combination of " + RGB_id + " and luminance image " + L_id + " into " + RGBimgView.id);
      var node = this.flowchart.flowchartOperation("LRGBCombination");
      if (this.global.get_flowchart_data) {
            return RGB_id;
      }

      var P = new LRGBCombination;
      P.channels = [ // enabled, id, k
            [false, "", 1.00000],
            [false, "", 1.00000],
            [false, "", 1.00000],
            [true, L_id, 1.00000]
      ];
      P.mL = this.par.LRGBCombination_lightness.val;
      P.mc = this.par.LRGBCombination_saturation.val;
      P.noiseReduction = true;

      RGBimgView.beginProcess(UndoFlag.NoSwapFile);

      P.executeOn(RGBimgView, false);

      RGBimgView.endProcess();

      this.printAndSaveProcessValues(P, "", RGBimgView.id);
      this.engine_end_process(node, targetWin, "LRGBCombination");

      this.guiUpdatePreviewId(RGBimgView.id);

      this.setAutoIntegrateFilters(RGBimgView.id, [ RGB_id, L_id ]);

      return RGBimgView.id;
}

runSCNR(imgWin, fixing_stars)
{
      var RGBimgView = imgWin.mainView
      if (!fixing_stars) {
            this.util.addProcessingStepAndStatusInfo("SCNR on " + RGBimgView.id);
      }
      var node = this.flowchart.flowchartOperation("SCNR" + (this.util.findKeywordName(imgWin, "AutoIntegrateStars") ? ":stars" : ""));
      if (this.global.get_flowchart_data) {
            return;
      }

      if (this.process_narrowband && this.par.leave_some_green.val && !fixing_stars) {
            var amount = this.par.leave_some_green_amount.val;
            this.util.addProcessingStep("Run SCNR using amount " + amount + " to leave some green color");
      } else {
            var amount = 1.00;
      }

      var P = this.runSCNRAmount(imgWin, amount);

      this.printAndSaveProcessValues(P, "", RGBimgView.id);
      this.engine_end_process(node, imgWin, "SCNR");

      this.guiUpdatePreviewId(RGBimgView.id);
}

// Run SCNR with a given amount, no logging, returns the process
runSCNRAmount(imgWin, amount)
{
      var P = new SCNR;
      P.amount = amount;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(imgWin.mainView, false);
      imgWin.mainView.endProcess();

      return P;
}

runMultiscaleLinearTransformSharpen(imgWin, maskWin)
{
      if (maskWin != null) {
            this.util.addProcessingStepAndStatusInfo("Sharpening on " + imgWin.mainView.id + " using mask " + maskWin.mainView.id);
      } else {
            this.util.addProcessingStepAndStatusInfo("Sharpening on " + imgWin.mainView.id);
      }
      var node = this.flowchart.flowchartOperation("MultiscaleLinearTransform:sharpen" + (this.util.findKeywordName(imgWin, "AutoIntegrateStars") ? ":stars" : ""));
      if (this.global.get_flowchart_data) {
            return;
      }

      var P = new MultiscaleLinearTransform;
      P.layers = [ // enabled, biasEnabled, bias, noiseReductionEnabled, noiseReductionThreshold, noiseReductionAmount, noiseReductionIterations
            [true, true, 0.000, false, 3.000, 1.00, 1],
            [true, true, 0.025, false, 3.000, 1.00, 1],
            [true, true, 0.075, false, 3.000, 1.00, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1],
            [true, true, 0.000, false, 3.000, 1.00, 1]
      ];
      P.deringing = true;
      P.deringingDark = 0.0100;     // old value -> 1.24: 0.0100
      
      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);

      if (maskWin != null) {
            /* Sharpen only light parts of the image. */
            this.setMaskChecked(imgWin, maskWin);
            imgWin.maskInverted = false;
      }

      P.executeOn(imgWin.mainView, false);

      if (maskWin != null) {
            imgWin.removeMask();
      }

      imgWin.mainView.endProcess();

      this.printAndSaveProcessValues(P, "sharpen", imgWin.mainView.id);
      this.engine_end_process(node, imgWin, "MultiscaleLinearTransform:sharpen");

      this.guiUpdatePreviewWin(imgWin);
}

writeProcessingStepsAndEndLog(alignedFiles, autocontinue, basename, iserror)
{
      var start_timer = this.util.startTimer();
      if (basename == null) {
            if (autocontinue) {
                  basename = "AutoContinue";
            } else {
                  basename = "AutoIntegrate";
            }
      }
      this.logfname = basename + this.util.getOptionalUniqueFilenamePart() + ".log";
      if (this.par.win_prefix_to_log_files.val && !this.global.get_flowchart_data) {
            this.logfname = this.util.ensure_win_prefix(this.logfname);
      }

      if (!this.global.write_processing_log_file) {
            console.writeln(basename + " log file not written.");
            this.util.stopTimer(start_timer, "writeProcessingStepsAndEndLog");
            return;
      }

      var dialogRet = this.util.ensureDialogFilePath(basename + ".log");
      if (dialogRet == 0) {
            // Canceled, do not save
            console.writeln(basename + " log file not written.");
            this.util.stopTimer(start_timer, "writeProcessingStepsAndEndLog");
            return;
      }

      if (dialogRet == 1) {
            // User gave explicit directory
            var processedPath = this.global.outputRootDir;
      } else {
            // Use defaults
            var processedPath = this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir);
      }
      processedPath = this.util.ensurePathEndSlash(processedPath);

      this.global.run_results.processing_steps_file = processedPath + this.logfname;

      console.writeln("Write processing steps to " + this.global.run_results.processing_steps_file);

      let logdata = this.util.endLog();
      if (logdata != null) {
            var file = new File();
            file.createForWriting(this.global.run_results.processing_steps_file);
            file.write(logdata);
            file.outTextLn("======================================");
            if (iserror) {
                  // In case of error write info to log file.
                  // Normally this is written from the console output.
                  if (this.lightFileNames != null) {
                        file.outTextLn("Dialog files:");
                        for (var i = 0; i < this.lightFileNames.length; i++) {
                              file.outTextLn(this.lightFileNames[i]);
                        }
                  }
                  if (alignedFiles != null) {
                        file.outTextLn("Aligned files:");
                        for (var i = 0; i < alignedFiles.length; i++) {
                              file.outTextLn(alignedFiles[i]);
                        }
                  }
                  file.outTextLn(this.global.processing_steps);
                  if (this.global.processing_warnings.length > 0) {
                        file.outTextLn("Processing warnings:");
                        file.outTextLn(this.global.processing_warnings);
                        console.warningln("Processing warnings:");
                        console.warningln(this.global.processing_warnings);
                  }
                  if (this.global.processing_errors.length > 0) {
                        file.outTextLn("Processing errors:");
                        file.outTextLn(this.global.processing_errors);
                        console.criticalln("Processing errors:");
                        console.criticalln(this.global.processing_errors);
                        this.global.processing_errors = "";
                  }
            }
            file.close();
      }
      this.util.stopTimer(start_timer, "Write processing errors to log file");
}

// Save flowchart of a failed run as an HTML file. Name is different so that the file of an
// earlier successful run is not overwritten. If the run failed before the first processing
// step there is nothing to save.
saveFailedFlowchartReport()
{
      var run = this.global.flowchartData != null ? this.global.flowchartData.run : null;
      if (!this.par.flowchart_savehtml.val
          || this.global.processing_canceled
          || !run
          || run.run_id != String(this.script_start_time)
          || this.flowchart.flowchartOperationList.length == 0)
      {
            return;
      }
      this.saveFlowchartReport("AutoIntegrateFlowchart_failed");
}

// Save flowchart as an HTML file to the AutoProcessed directory
saveFlowchartReport(name = "AutoIntegrateFlowchart")
{
      if (this.global.outputRootDir == "") {
            console.warningln("No output directory, flowchart HTML file is not saved");
            return;
      }
      try {
            var processedPath = this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir);
            this.util.ensureDir(processedPath);
            var fname = this.util.ensure_win_prefix(name) + this.util.getOptionalUniqueFilenamePart() + ".html";
            var report = new AutoIntegrateFlowchartReport(this.global);
            report.save(this.util.ensurePathEndSlash(processedPath) + fname, this.global.flowchartData);
      } catch (ex) {
            // Processing is already completed, do not fail
            this.util.addWarningStatus("Failed to save flowchart HTML file, " + ex);
      }
}

writeTestmodeLog(text, fname)
{
      var start_timer = this.util.startTimer();
      console.writeln("writeTestmodeLog: " + fname);
      fname = this.util.ensure_win_prefix(fname);
      var processedPath = this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir);
      processedPath = this.util.ensurePathEndSlash(processedPath);

      this.global.run_results.testmode_log_name = processedPath + fname;

      var file = new File();
      file.createForWriting(this.global.run_results.testmode_log_name);
      file.outTextLn(text);
      file.close();
      this.util.stopTimer(start_timer, "writeTestmodeLog");
}

// Find window and optionally search without a prefix
// Used to find AutoContinue images
findWindowCheckBaseNameIf(id, check_base_name)
{
      if (this.global.debug) console.writeln("findWindowCheckBaseNameIf: " + id);
      var win = this.util.findWindowOrFile(this.util.ensure_win_prefix(id));
      if (win == null && check_base_name && this.ppar.win_prefix != this.ppar.autocontinue_win_prefix) {
            // Try to find without prefix so we can autocontinue
            // from default run but will have new output
            // file names.
            win = this.util.findWindowOrFile(this.util.ensure_win_prefix_ex(id, this.ppar.autocontinue_win_prefix));
      }
      return win;
}

// Find window id and optionally search without a prefix
// Used to find AutoContinue images
findWindowIdCheckBaseNameIf(name, check_base_name)
{
      var id = this.util.findWindowOrFileId(this.util.ensure_win_prefix(name));
      if (id == null && check_base_name && this.ppar.win_prefix != this.ppar.autocontinue_win_prefix) {
            // Try to find with autocontinue prefix so we can autocontinue
            // from other run but will have new output
            // file names.
            id = this.util.findWindowOrFileId(this.util.ensure_win_prefix_ex(name, this.ppar.autocontinue_win_prefix));
            this.autocontinue_prefix = this.ppar.autocontinue_win_prefix;
      } else {
            this.autocontinue_prefix = this.ppar.win_prefix;
      }
      if (id) {
            console.writeln("findWindowIdCheckBaseNameIf: found " + id);
      }
      return id;
}

// Find window with a prefix. If not found and check_base is true
// then try without prefix
findWindowNoPrefixIf(id, check_base)
{
      var win = this.util.findWindowOrFile(id);
      if (win == null && check_base && this.ppar.win_prefix != '' && id.startsWith(this.ppar.win_prefix)) {
            // Try without prefix
            var win = this.util.findWindowOrFile(id.substring(this.ppar.win_prefix.length));
      }
      if (win == null && check_base && this.ppar.win_prefix != '' && id.startsWith(this.ppar.win_prefix)) {
            // Try with autocontinue prefix
            var basename = id.substring(this.ppar.win_prefix.length);
            var win = this.util.findWindowOrFile(this.ppar.autocontinue_win_prefix + basename);
      }
      return win;
}

// Try to find window with file name. 
// If not found read it.
findOrReadImage(fname, new_id)
{
      console.writeln("findOrReadImage " + fname);

      var id = File.extractName(fname);
      if (this.util.findWindow(id)) {
            // we have already loaded the file into memory
            console.writeln("findOrReadImage, use already loaded image " + id);
            return id;
      }

      // read the file
      console.writeln("findOrReadImage, reading file " + fname);
      var imageWindows = ImageWindow.open(fname);
      if (!imageWindows || imageWindows.length == 0) {
            this.util.throwFatalError("*** findOrReadImage Error: file " + fname + ", imageWindows.length: " + imageWindows.length);
      }
      var imageWindow = imageWindows[0];
      if (imageWindow == null) {
            this.util.throwFatalError("*** findOrReadImage Error: Can't read file: " + fname);
      }
      if (imageWindow.mainView.id != new_id) {
            console.writeln("findOrReadImage, read id " + imageWindow.mainView.id + ", renamed to " + new_id);
            imageWindow.mainView.id = new_id;
      } else {
            console.writeln("findOrReadImage, read id " + imageWindow.mainView.id);
      }
      return imageWindow.mainView.id;
}

// Used to find AutoContinue images
findIntegratedLightImage(channel, filtered_lights, new_id)
{
      for (var i = 0; i < filtered_lights.allfilesarr.length; i++) {
            if (filtered_lights.allfilesarr[i].filter == channel) {
                  if (filtered_lights.allfilesarr[i].files.length == 1) {
                        // Only one file, assume it is the integrated file
                        var id = this.findOrReadImage(filtered_lights.allfilesarr[i].files[0].name, new_id);
                        if (id) {
                              console.writeln("findIntegratedChannelImage: found " + id);
                        }
                        return id;
                  } else {
                        return null;
                  }
            }
      }
      return null;
}

findIntegratedChannelImage(channel, check_base_name, filtered_lights)
{
      var cropextensions = [ '_crop', '' ];
      // First search from memory only
      for (var i = 0; i < cropextensions.length; i++) {
            var id = this.findWindowIdCheckBaseNameIf("Integration_" + channel + cropextensions[i], check_base_name);
            if (id != null) {
                  return id;
            }
      }
      // Try to read from disk
      if (filtered_lights != null) {
            id = this.findIntegratedLightImage(channel, filtered_lights, "Integration_" + channel + "_map");
      } else {
            id = null;
      }
      return id;
}

findIntegratedRGBImage(check_base_name, filtered_lights)
{
      var id = this.findIntegratedChannelImage("RGB", check_base_name, null);
      if (id == null && filtered_lights != null) {
            id = this.findIntegratedLightImage('C', filtered_lights, "Integration_RGB");
      }
      return id;
}

findIntegratedChannelAndRGBImages(check_base_name)
{
      if (this.lightFileNames != null && this.par.integrated_lights.val) {
            var filtered_lights = this.getFilterFiles(this.lightFileNames, this.global.pages.LIGHTS, '');
      } else {
            var filtered_lights = null;
      }

      this.L_id = this.findIntegratedChannelImage("L", check_base_name, filtered_lights);
      this.R_id = this.findIntegratedChannelImage("R", check_base_name, filtered_lights);
      this.G_id = this.findIntegratedChannelImage("G", check_base_name, filtered_lights);
      this.B_id = this.findIntegratedChannelImage("B", check_base_name, filtered_lights);
      this.H_id = this.findIntegratedChannelImage("H", check_base_name, filtered_lights);
      this.S_id = this.findIntegratedChannelImage("S", check_base_name, filtered_lights);
      this.O_id = this.findIntegratedChannelImage("O", check_base_name, filtered_lights);
      this.RGB_color_id = this.findIntegratedRGBImage(check_base_name, filtered_lights);
}

fileNamesFromOutputData(outputFileData)
{
      var newFileNames = [];
      for (var i = 0; i < outputFileData.length; i++) {
            var filePath = outputFileData[i][0];
            if (filePath != null && filePath != "") {
                  newFileNames[newFileNames.length] = filePath;
            }
      }
      return newFileNames;
}

debayerImages(fileNames)
{
      var succ = true;

      this.util.addStatusInfo("Debayer " + fileNames.length + " images");
      this.util.addProcessingStep("debayerImages, fileNames[0] " + fileNames[0]);
      var node = this.flowchart.flowchartOperation("Debayer");
      if (this.global.get_flowchart_data) {
            return fileNames;
      }

      var P = new Debayer;
      P.cfaPattern = this.global.debayerPattern_enums[this.global.debayerPattern_values.indexOf(this.local_debayer_pattern)];
      P.targetItems = this.fileNamesToEnabledPath(fileNames);
      P.outputDirectory = this.global.outputRootDir + this.global.AutoOutputDir;
      P.overwriteExistingFiles = true;

      try {
            succ = P.executeGlobal();
      } catch(err) {
            succ = false;
            this.util.addCriticalStatus(err.toString());
      }

      this.printAndSaveProcessValues(P);
      this.engine_end_process(node);

      if (!succ) {
            console.criticalln("Debayer failed");
            this.util.addProcessingStep("Error, maybe debayer pattern was not correctly selected");
            this.util.throwFatalError("Debayer failed");
      }

      return this.fileNamesFromOutputData(P.outputFileData);
}

runBandingReduction(imageWindow)
{
      console.writeln("runBandingReduction");
      var node = this.flowchart.flowchartOperation("BandingReduction");
      if (this.global.get_flowchart_data) {
            return;
      }

      var bandingEngine = new AutoIntegrateBandingEngine();

      bandingEngine.setAmount(this.par.banding_reduction_amount.val);
      bandingEngine.setHighlightProtect(this.par.banding_reduction_protect_highlights.val);

      bandingEngine.setTargetImage(imageWindow.mainView.image);
      bandingEngine.doit(imageWindow.mainView);
      this.engine_end_process(node);
}

bandingEngineForImages(fileNames)
{
      this.util.addStatusInfo("Banding reduction for " + fileNames.length + " images");
      this.util.addProcessingStep("bandingEngineForImages, fileNames[0] " + fileNames[0]);
      var node = this.flowchart.flowchartOperation("BandingReduction");
      if (this.global.get_flowchart_data) {
            return fileNames;
      }

      var newFileNames = [];
      var outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
      var outputExtension = ".xisf";

      var bandingEngine = new AutoIntegrateBandingEngine();

      bandingEngine.setAmount(this.par.banding_reduction_amount.val);
      bandingEngine.setHighlightProtect(this.par.banding_reduction_protect_highlights.val);

      for (var i = 0; i < fileNames.length; i++) {
            console.writeln("bandingEngineForImages, "+ fileNames[i]);
            var imageWindows = ImageWindow.open(fileNames[i]);
            if (!imageWindows || imageWindows.length == 0) {
                  this.util.throwFatalError("***bandingEngineForImages Error: imageWindows.length: " + imageWindows.length);
            }
            var imageWindow = imageWindows[0];
            if (imageWindow == null) {
                  this.util.throwFatalError("***bandingEngineForImages Error: Can't read file: " + fileNames[i]);
            }

            bandingEngine.setTargetImage(imageWindow.mainView.image);
            bandingEngine.doit(imageWindow.mainView);

            var filePath = this.generateNewFileName(fileNames[i], outputDir, "_cb", outputExtension);

            if (!this.writeImage(filePath, imageWindow)) {
                  this.util.throwFatalError("***bandingEngineForImages Error: Can't write output image: " + filePath);
            }
            newFileNames[newFileNames.length] = filePath;
            this.util.closeOneWindow(imageWindow);
      }
      this.engine_end_process(node);

      return newFileNames;
}

// True if channels are extracted from color camera dual-band images
// into separate Ha and OIII files.
isDualBandExtraction()
{
      return this.par.extract_channel_mapping.val == 'Dual-band (Ha/OIII)';
}

// PixelMath expression for O channel from dual-band color images, see extractChannels.
dualBandOExpression(g, b, ha, ha_median)
{
      var expression = "(2*" + g + " + " + b + ")/3";
      if (this.par.extract_channel_ha_leak.val > 0) {
            expression = expression + " - " + this.par.extract_channel_ha_leak.val + "*(" + ha + " - " + ha_median + ")";
      }
      return expression;
}

// Narrowband channels that Extract channels option creates from a color image, or an empty
// string if it does not create narrowband channels. HSO and HOS are in R, G, B order.
narrowbandExtractionChannels()
{
      if (this.isDualBandExtraction()) {
            return "HO";
      }
      var mapping = this.par.extract_channel_mapping.val;
      return mapping == "HSO" || mapping == "HOS" ? mapping : "";
}

// True if AutoContinue should extract narrowband channels from the integrated color image.
// Images that are made from narrowband channels are not extracted again.
isNarrowbandExtractionFromRGB(win)
{
      return this.narrowbandExtractionChannels() != "" &&
             win != null &&
             win.mainView.image.isColor &&
             this.util.getKeywordValue(win, "AutoIntegrateNarrowband") != "true";
}

// True if start images found by autocontinueHasNarrowband are extracted from a color image
autocontinueExtractsNarrowband()
{
      return this.preprocessed_images == this.global.start_images.RGB &&
             this.isNarrowbandExtractionFromRGB(this.util.findWindow(this.RGB_color_id));
}

// Extract narrowband channels from a linear integrated color image. This is the same as extracting channels from each light file, but it can be used in
// AutoContinue to try narrowband palettes without integrating the images again.
// Source image is not changed.
extractNarrowbandFromRGB(RGB_id)
{
      var channels = this.narrowbandExtractionChannels();
      this.util.addProcessingStepAndStatusInfo("Extract " + channels.split("").join(", ") + " channels from " + RGB_id);

      var source = this.util.findWindow(RGB_id);
      var ids = [ 'R', 'G', 'B' ].map((channel) => this.extractRGBchannel(RGB_id, channel, true));
      if (this.isDualBandExtraction()) {
            // Combine G and B into O channel
            var P = new PixelMath;
            P.expression = this.dualBandOExpression("$T", ids[2], ids[0], this.util.findWindow(ids[0]).mainView.image.median());
            P.useSingleExpression = true;
            P.createNewImage = false;
            P.truncate = true;

            var gWin = this.util.findWindow(ids[1]);
            gWin.mainView.beginProcess(UndoFlag.NoSwapFile);
            P.executeOn(gWin.mainView);
            gWin.mainView.endProcess();
            this.printAndSaveProcessValues(P, "extract O", RGB_id);
            this.util.closeOneWindowById(ids[2]);
      }

      var setChannel = (win, channel) => {
            win.keywords = source.keywords;
            win.mainView.id = this.util.ensure_win_prefix("Integration_" + channel);
            this.util.setFITSKeyword(win, "FILTER", channel, "AutoIntegrate extracted channel");
            this.util.setFITSKeyword(win, "AutoIntegrateExtracted", "true", "Channel is extracted from a color image");
            this.util.addScriptWindow(win.mainView.id);
            win.show();
            return win.mainView.id;
      };
      for (var i = 0; i < channels.length; i++) {
            this[channels[i] + "_id"] = setChannel(this.util.findWindow(ids[i]), channels[i]);
      }
      this.RGB_color_id = null;

      // Continue in the same way as from integrated narrowband images
      this.is_color_files = false;
      this.is_rgb_files = false;
      this.is_narrowband_files = true;
      this.process_narrowband = true;
      this.channels_extracted = true;
      this.preprocessed_images = this.global.start_images.L_R_G_B;
}

// Write extracted channel image to a file and add it to the file list.
writeExtractedChannel(win, fileName, outputDir, outputExtension, filter, newFileNames)
{
      var filePath = this.generateNewFileName(fileName, outputDir, "_" + filter, outputExtension);
      this.util.setFITSKeyword(win, "FILTER", filter, "AutoIntegrate extracted channel")
      if (!this.writeImage(filePath, win)) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("*** extractChannels Error: Can't write output image: " + filePath);
      }
      newFileNames[newFileNames.length] = filePath;
      this.util.closeOneWindow(win);
}

// Extract channels from color/OSC/DSLR files. As a result
// we get a new file list with channel files.
//
// With dual-band option R channel is saved as H. G and B channels both
// contain OIII so they are combined into one O channel as a weighted
// average (2*G + B)/3. Green is weighted by two since there are two green
// pixels for each blue pixel. Green and blue pixels also see some Ha light. That
// leak is removed from the O channel by subtracting a part of the R channel signal
// above its median. In Seestar dual-band images G and B followed R with a ratio of
// about 0.15 - 0.25 also in areas with little OIII.
extractChannels(fileNames)
{
      var newFileNames = [];
      var outputDir = this.global.outputRootDir + this.global.AutoOutputDir;
      var outputExtension = ".xisf";
      var dualband = this.isDualBandExtraction();
      if (this.par.extract_channel_mapping.val == 'LRGB') {
            var channel_map = "RGB";
      } else if (dualband) {
            var channel_map = "HO";
      } else {
            var channel_map = this.par.extract_channel_mapping.val;
      }

      this.util.addStatusInfo("Extract channels, " + this.par.extract_channel_mapping.val);
      this.util.addProcessingStep("extractChannels, " + this.par.extract_channel_mapping.val + ", fileNames[0] " + fileNames[0]);
      var node = this.flowchart.flowchartOperation("ChannelExtraction");
      
      for (var i = 0; i < fileNames.length; i++) {
            if (this.global.get_flowchart_data) {
                  if (this.par.extract_channel_mapping.val == 'LRGB') {
                        var filePath = this.generateNewFileName(fileNames[i], outputDir, "_L", outputExtension);
                        this.flowchartNewIntegrationImage(fileNames[i], this.util.ensure_win_prefix(File.extractName(filePath)));
                        newFileNames[newFileNames.length] = filePath;
                  }
                  filePath = this.generateNewFileName(fileNames[i], outputDir, "_" + channel_map[0], outputExtension);
                  this.flowchartNewIntegrationImage(fileNames[i], this.util.ensure_win_prefix(File.extractName(filePath)));
                  newFileNames[newFileNames.length] = filePath;

                  filePath = this.generateNewFileName(fileNames[i], outputDir, "_" + channel_map[1], outputExtension);
                  this.flowchartNewIntegrationImage(fileNames[i], this.util.ensure_win_prefix(File.extractName(filePath)));
                  newFileNames[newFileNames.length] = filePath;

                  if (!dualband) {
                        filePath = this.generateNewFileName(fileNames[i], outputDir, "_" + channel_map[2], outputExtension);
                        newFileNames[newFileNames.length] = filePath;
                        this.flowchartNewIntegrationImage(fileNames[i], this.util.ensure_win_prefix(File.extractName(filePath)));
                  }

                  continue;
            }
            // Open source image window from a file
            var imageWindows = ImageWindow.open(fileNames[i]);
            if (!imageWindows || imageWindows.length == 0) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("*** extractChannels Error: imageWindows.length: " + imageWindows.length);
            }
            var imageWindow = imageWindows[0];
            if (imageWindow == null) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("*** extractChannels Error: Can't read file: " + fileNames[i]);
            }

            // Extract channels and save each channel to a separate file.
            if (this.par.extract_channel_mapping.val == 'LRGB') {
                  var targetWindow = this.extractLchannel(imageWindow, true);
                  var filePath = this.generateNewFileName(fileNames[i], outputDir, "_L", outputExtension);
                  this.util.setFITSKeyword(targetWindow, "FILTER", "L", "AutoIntegrate extracted channel")
                  // Save window
                  if (!this.writeImage(filePath, targetWindow)) {
                        this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                        this.util.throwFatalError("*** extractChannels Error: Can't write output image: " + filePath);
                  }
                  newFileNames[newFileNames.length] = filePath;
                  this.util.closeOneWindow(targetWindow);
            }

            var rId = this.extractRGBchannel(imageWindow.mainView.id, 'R', true);
            var rWin = this.util.findWindow(rId);
            var rMedian = rWin.mainView.image.median();
            if (dualband) {
                  // R is needed to remove Ha leak, keep a copy since the window is closed after writing
                  var haId = this.util.copyWindow(rWin, this.util.ensure_win_prefix("AutoIntegrate_Ha_leak")).mainView.id;
            }
            this.writeExtractedChannel(rWin, fileNames[i], outputDir, outputExtension, channel_map[0], newFileNames);

            var gId = this.extractRGBchannel(imageWindow.mainView.id, 'G', true);
            var gWin = this.util.findWindow(gId);
            var bId = this.extractRGBchannel(imageWindow.mainView.id, 'B', true);
            var bWin = this.util.findWindow(bId);

            if (dualband) {
                  // Combine G and B into OIII channel, keep G image and its keywords
                  var P = new PixelMath;
                  P.expression = this.dualBandOExpression("$T", bId, haId, rMedian);
                  console.writeln("extractChannels, O channel " + P.expression);
                  P.useSingleExpression = true;
                  P.createNewImage = false;
                  P.truncate = true;
                  gWin.mainView.beginProcess(UndoFlag.NoSwapFile);
                  P.executeOn(gWin.mainView);
                  gWin.mainView.endProcess();
                  this.util.closeOneWindow(bWin);
                  this.util.closeOneWindowById(haId);
                  this.writeExtractedChannel(gWin, fileNames[i], outputDir, outputExtension, channel_map[1], newFileNames);
            } else {
                  this.writeExtractedChannel(gWin, fileNames[i], outputDir, outputExtension, channel_map[1], newFileNames);
                  this.writeExtractedChannel(bWin, fileNames[i], outputDir, outputExtension, channel_map[2], newFileNames);
            }

            // Close window
            this.util.closeOneWindow(imageWindow);
      }
      this.engine_end_process(node);
      return newFileNames;
}

findGCStartWindowCheckBaseNameIf(id, check_base_name)
{
      var cropextensions = [ '_crop', '' ];
      var extensions = [ '_GC', '_ABE', '_DBE', '_ADBE' ];

      if (this.global.debug) console.writeln("findGCStartWindowCheckBaseNameIf: " + id + ", check_base_name: " + check_base_name);

      for (var i = 0; i < cropextensions.length; i++) {
            for (var j = 0; j < extensions.length; j++) {
                  var win = this.findWindowCheckBaseNameIf(id + cropextensions[i] + extensions[j], check_base_name);
                  if (win) {
                        console.writeln("findCGStartWindowCheckBaseNameIf: found " + win.mainView.id);
                        return win;
                  }
            }
      }
      return null;
}

findStartWindowCheckBaseNameIf(id, check_base_name)
{
      var win = this.findWindowCheckBaseNameIf(id, check_base_name);
      if (win) {
            console.writeln("findStartWindowCheckBaseNameIf: found " + win.mainView.id);
      }
      return win;
}

findStartWindowCheckBaseNameArrayIf(idarray, check_base_name)
{
      for (var i = 0; i < idarray.length; i++) {
            var win = this.findWindowCheckBaseNameIf(idarray[i], check_base_name);
            if (win) {
                  console.writeln("findStartWindowCheckBaseNameArrayIf: found " + win.mainView.id);
                  return win;
            }
      }
      return null;
}

findStartImages(auto_continue, check_base_name, can_update_preview)
{
      if (this.global.get_flowchart_data || this.par.generate_masters_only.val) {
            return this.global.start_images.NONE;
      }

      /* Check if we have manually done histogram transformation. */
      this.L_HT_start_win = this.findStartWindowCheckBaseNameIf("L_HT", check_base_name);
      this.RGB_HT_start_win = this.findStartWindowCheckBaseNameIf("RGB_HT", check_base_name);

      /* Check if we have manual gradient corrected files. */
      this.L_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_L", check_base_name);
      this.R_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_R", check_base_name);
      this.G_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_G", check_base_name);
      this.B_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_B", check_base_name);
      this.H_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_H", check_base_name);
      this.S_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_S", check_base_name);
      this.O_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_O", check_base_name);
      this.RGB_GC_start_win = this.findGCStartWindowCheckBaseNameIf("Integration_RGB", check_base_name);

      this.findIntegratedChannelAndRGBImages(check_base_name);

      if (this.util.is_enhancements_option() || this.util.is_narrowband_option()) {
            for (var i = 0; i < this.global.final_windows.length; i++) {
                  this.final_win = this.findWindowNoPrefixIf(this.global.final_windows[i], check_base_name);
                  if (this.final_win != null) {
                        break;
                  }
            }
      }
      if (this.L_GC_start_win != null || this.L_HT_start_win != null || this.L_id != null) {
            this.is_luminance_images = true;
      } else {
            this.is_luminance_images = false;
      }

      var preview_id = null;

      if (this.final_win != null) {
            /*
             * Final image.
             */
            this.util.addProcessingStep("Start from final image " + this.final_win.mainView.id);
            preview_id = this.final_win.mainView.id;
            this.preprocessed_images = this.global.start_images.FINAL;

      } else if (this.checkAutoCont(this.L_HT_start_win) && this.checkAutoCont(this.RGB_HT_start_win)) {
            /* 
             * L,RGB HistogramTransformation / stretched 
             */
            this.util.addProcessingStep("Start from L,RGB HistogramTransformation");
            preview_id = this.L_HT_start_win.mainView.id;
            this.preprocessed_images = this.global.start_images.L_RGB_HT;
            if (this.util.getKeywordValue(this.RGB_HT_start_win, "AutoIntegrateNarrowband") == "true") {
                  this.process_narrowband = true;
            }

      } else if (this.checkAutoCont(this.RGB_HT_start_win)) {
            /* 
             * RGB (color) HistogramTransformation / stretched 
             */
            this.util.addProcessingStep("Start from RGB (color) HistogramTransformation " + this.RGB_HT_start_win.mainView.id);
            preview_id = this.RGB_HT_start_win.mainView.id;
            this.preprocessed_images = this.global.start_images.RGB_HT;
            if (this.util.getKeywordValue(this.RGB_HT_start_win, "AutoIntegrateNarrowband") == "true") {
                  this.process_narrowband = true;
            }

      } else if ((this.checkAutoCont(this.R_GC_start_win) && this.checkAutoCont(this.G_GC_start_win) && this.checkAutoCont(this.B_GC_start_win)) ||
                 (this.checkAutoCont(this.H_GC_start_win) && this.checkAutoCont(this.O_GC_start_win))) 
      {
            /* 
             * L,R,G,B,H,S,O integrated, gradient corrected 
             */
            this.util.addProcessingStep("Start from L,R,G,B,H,S,O integrated, gradient corrected");
            preview_id = this.checkAutoCont(this.R_GC_start_win) ? this.R_GC_start_win.mainView.id : this.H_GC_start_win.mainView.id;
            this.preprocessed_images = this.global.start_images.L_R_G_B_GC;
            this.process_narrowband = this.checkAutoCont(this.H_GC_start_win) || this.checkAutoCont(this.O_GC_start_win);
            this.L_id = null;
            this.R_id = null;
            this.G_id = null;
            this.B_id = null;
            this.H_id = null;
            this.S_id = null;
            this.O_id = null;

      } else if (this.checkAutoCont(this.RGB_GC_start_win)) {
            /* 
             * RGB (color) integrated, gradient corrected 
             */
            this.util.addProcessingStep("Start from RGB (color) integrated, gradient corrected " + this.RGB_GC_start_win.mainView.id);
            preview_id = this.RGB_GC_start_win.mainView.id;
            this.preprocessed_images = this.global.start_images.RGB_GC;
            if (this.util.getKeywordValue(this.RGB_GC_start_win, "AutoIntegrateNarrowband") == "true") {
                  this.process_narrowband = true;
            }
      
      } else if ((this.R_id != null && this.G_id != null && this.B_id != null) ||
                 (this.H_id != null && this.O_id != null)) 
      {
            /* 
             * L,R,G,B,H,S,O integrated images 
             */
            this.util.addProcessingStep("Start from L,R,G,B,H,S,O integrated images");
            preview_id = this.R_id != null ? this.R_id : this.H_id;
            var check_name = this.ppar.win_prefix + "Integration_RGB";
            if (auto_continue && this.util.findWindow(check_name)) {
                  this.util.throwFatalError("Cannot start AutoContinue, processed image " + check_name + " already exists. " +
                                    "Close previously processed images or use a different window prefix.")
            }
            this.checkAutoCont(this.util.findWindow(this.R_id));
            this.checkAutoCont(this.util.findWindow(this.H_id));
            this.is_rgb_files = this.R_id != null && this.G_id != null && this.B_id != null;
            this.is_narrowband_files = this.H_id != null || this.O_id != null;
            this.process_narrowband = this.is_narrowband_files;
            if (this.H_id != null && this.O_id != null &&
                this.util.getKeywordValue(this.util.findWindow(this.H_id), "AutoIntegrateExtracted") == "true")
            {
                  this.channels_extracted = true;
            }
            this.preprocessed_images = this.global.start_images.L_R_G_B;

      } else if (this.RGB_color_id != null) {
            /* 
             * RGB (color) integrated image 
             */
            this.util.addProcessingStep("Start from RGB (color) integrated image " + this.RGB_color_id);
            preview_id = this.RGB_color_id;
            let win = this.util.findWindow(this.RGB_color_id);
            if (this.util.getKeywordValue(win, "AutoIntegrateNarrowband") == "true") {
                  this.process_narrowband = true;
            }
            if (this.checkOSCfilter(win)) {
                  this.is_color_files = true;
            }
            if (auto_continue && this.isNarrowbandExtractionFromRGB(win)) {
                  // Narrowband channels are extracted in createChannelImages
                  this.checkWinFilePathForOutputDir(win);
                  this.process_narrowband = true;
            }
            this.preprocessed_images = this.global.start_images.RGB;

      } else {
            /*
             * No start image.
             */
            console.writeln("No start image");
            this.preprocessed_images = this.global.start_images.NONE;
      }
      if (preview_id != null && auto_continue && can_update_preview) {
            this.guiUpdatePreviewId(preview_id);
      }
      return this.preprocessed_images;
}

autocontinueHasNarrowband()
{
      this.process_narrowband = false;
      this.findStartImages(true, true, true);
      return this.process_narrowband;
}

getFileProcessedStatusEx(fileNames, postfix, outputDir, outputExtension = ".xisf")
{
      if (!this.par.use_processed_files.val) {
            return { processed: [], unprocessed: fileNames };
      }
      var processed = [];
      var unprocessed = [];
      for (var i = 0; i < fileNames.length; i++) {
            var processedName = this.generateNewFileName(fileNames[i], outputDir, postfix, outputExtension);
            if (File.exists(processedName)) {
                  console.writeln("getFileProcessedStatus, found processed file " + processedName);
                  processed.push(processedName);
            } else {
                  console.writeln("getFileProcessedStatus, could not find processed file " + processedName);
                  unprocessed.push(fileNames[i]);
            }
      }
      console.writeln("Found " + processed.length + "/" + fileNames.length + " files already processed.");
      return { processed: processed, unprocessed: unprocessed };
}

getFileProcessedStatus(fileNames, postfix)
{
      return this.getFileProcessedStatusEx(fileNames, postfix, this.global.outputRootDir + this.global.AutoOutputDir);
}

preprocessedName(pi)
{
      switch (pi) {
            case this.global.start_images.NONE:
                  return "None";
            case this.global.start_images.L_R_G_B_GC:
                  return "Background extracted and integrated channel images";
            case this.global.start_images.RGB_GC:
                  return "Background extracted and integrated RGB image";
            case this.global.start_images.L_RGB_HT:
                  return "Stretched L and RGB images";
            case this.global.start_images.RGB_HT:
                  return "Stretched RGB image";
            case this.global.start_images.L_R_G_B:
                  return "Integrated channel images";
            case this.global.start_images.RGB:
                  return "Integrated RGB image";
            case this.global.start_images.FINAL:
                  return "Final image";
            case this.global.start_images.CALIBRATE_ONLY:
                  return "Calibrate only";
            default:
                  return "Unknown " + pi;
      }
}

doAutoMapping(channel_list)
{
      // Sotr channel list
      channel_list.sort();

      // Find channel_list from this.global.narrowbandAutoMapping inputs
      for (var i = 0; i < this.global.narrowbandAutoMapping.length; i++) {
            // Sort the input channels
            this.global.narrowbandAutoMapping[i].input.sort();
            // Compare with channel_list
            if (this.util.arraysEqual(this.global.narrowbandAutoMapping[i].input, channel_list)) {
                  // We have a match
                  if (this.global.narrowbandAutoMapping[i].check_ha_mapping) {
                        // Check if there is Ha mapping
                        if (this.par.use_RGBHa_Mapping.val || this.par.use_RGBNB_Mapping.val) {
                              // There is special Ha mapping.
                              console.writeln("doAutoMapping: Found Ha mapping for " + channel_list.join(", "));
                              return;
                        }
                  }
                  // Set the output channels
                  console.writeln("doAutoMapping: Found auto mapping for " + channel_list.join(", ") + " -> " + this.global.narrowbandAutoMapping[i].output);
                  // Set the output channels
                  var palette = this.findNarrowBandPalette(this.global.narrowbandAutoMapping[i].output);
                  this.local_narrowband_mapping = palette.name;
                  this.local_R_mapping = palette.R;
                  this.local_G_mapping = palette.G;
                  this.local_B_mapping = palette.B;
                  // If we have L in channel_list, do L mapping too
                  if (channel_list.indexOf("L") >= 0) {
                        // Set the L mapping
                        this.local_L_mapping = "L";
                  } else {
                        // No L in channel_list, set L mapping to empty
                        this.local_L_mapping = "";
                  }
                  if (this.global.narrowbandAutoMapping[i].rgb_stars) {
                        // Set the RGB stars flag
                        this.local_RGB_stars = true;
                  } else {
                        // No RGB stars, set the flag to false
                        this.local_RGB_stars = false;
                  }
                  return;
            }
      }
      // Auto mapping failed, throw an error
      throw new Error("No auto mapping found for channels " + channel_list.join(", ") + ". Please select the mapping manually.");
}

findAutoMappingForLights(filtered_lights)
{
      // Find the auto mapping for the given filtered lights
      // as returned from this.getFilterFiles()
      if (filtered_lights == null || filtered_lights.allfilesarr.length == 0) {
            console.writeln("findAutoMappingForLights: No filtered lights found");
            return;
      }

      // Find filters for which we have files
      // and create an array of filters.
      var channel_list = [];
      for (var i = 0; i < filtered_lights.allfilesarr.length; i++) {
            if (filtered_lights.allfilesarr[i].files.length == 0) {
                  // console.writeln("findAutoMappingForLights: No files for channel " + filtered_lights.allfilesarr[i].filter);
                  continue;
            }
            channel_list.push(filtered_lights.allfilesarr[i].filter);
      }
      if (channel_list.length == 0) {
            this.util.throwFatalError("findAutoMappingForLights: No channels found, nothing to do");
            return;
      }
      console.writeln("findAutoMappingForLights: auto mapping: " + channel_list.join(", "));
      this.doAutoMapping(channel_list);
}

findAutoMappingForIntegratedImages(preprocessed_images)
{
      // Find the auto mapping for the given preprocessed images
      // preprocessed_images is one of this.global.start_images values
      var channel_list = [];
      switch (preprocessed_images) {
            case this.global.start_images.L_R_G_B_GC:
                  // We have gradien corrected L,R,G,B,H,S,O images
                  if (this.checkAutoCont(this.L_GC_start_win)) {
                        channel_list.push("L");
                  }
                  if (this.checkAutoCont(this.R_GC_start_win)) {
                        channel_list.push("R");
                  }
                  if (this.checkAutoCont(this.G_GC_start_win)) {
                        channel_list.push("G");
                  }
                  if (this.checkAutoCont(this.B_GC_start_win)) {
                        channel_list.push("B");
                  }
                  if (this.checkAutoCont(this.H_GC_start_win)) {
                        channel_list.push("H");
                  }
                  if (this.checkAutoCont(this.S_GC_start_win)) {
                        channel_list.push("S");
                  }
                  if (this.checkAutoCont(this.O_GC_start_win)) {
                        channel_list.push("O");
                  }
                  if (channel_list.length == 0) {
                        this.util.throwFatalError("findAutoMappingForIntegratedImages: No L,R,G,B,H,S,O images found, nothing to do");
                        return;
                  }
                  break;
            case this.global.start_images.L_R_G_B:
                  // We have L,R,G,B,H,S,O images
                  if (this.L_id != null) {
                        channel_list.push("L");
                  }
                  if (this.R_id != null) {
                        channel_list.push("R");
                  }
                  if (this.G_id != null) {
                        channel_list.push("G");
                  }
                  if (this.B_id != null) {
                        channel_list.push("B");
                  }
                  if (this.H_id != null) {
                        channel_list.push("H");
                  }
                  if (this.S_id != null) {
                        channel_list.push("S");
                  }
                  if (this.O_id != null) {
                        channel_list.push("O");
                  }
                  if (channel_list.length == 0) {
                        this.util.throwFatalError("findAutoMappingForIntegratedImages: No L,R,G,B,H,S,O images found, nothing to do");
                        return;
                  }
                  break;
            default:
                  // We do not have L,R,G,B,H,S,O images, nothing to do
                  console.writeln("findAutoMappingForIntegratedImages: No L,R,G,B,H,S,O images found, nothing to do");
                  return;
      }
      console.writeln("findAutoMappingForIntegratedImages: auto mapping: " + channel_list.join(", "));
      this.doAutoMapping(channel_list);
}

isAllRGBImages(filtered_lights)
{
      // Check if we have R,G,B images in filtered_lights
      if (filtered_lights == null || filtered_lights.allfilesarr.length == 0) {
            console.writeln("isAllRGBImages: No filtered lights found");
            return false;
      }
      let rgb_count = 0;
      for (var i = 0; i < filtered_lights.allfilesarr.length; i++) {
            if (filtered_lights.allfilesarr[i].files.length > 0 
                  && (filtered_lights.allfilesarr[i].filter == 'R'
                        || filtered_lights.allfilesarr[i].filter == 'G'
                        || filtered_lights.allfilesarr[i].filter == 'B')) 
            {
                  rgb_count++;
            }
      }
      return rgb_count == 3;
}

/* Create master L, R, G and B images, or a Color image
 *
 * check for preprocessed images
 * get files from dialog
 * if we have bias, dark or flat files, run  image calibration
 * by default run cosmetic correction
 * for color files do debayering
 * by default run ImageAnalysis
 * run star alignment
 * optionally run local normalization 
 * find files for each L, R, G and B channels
 * run image integration to create L, R, G and B images, or color image
 * 
 * Return values:
 *    this.retval.ERROR      - error
 *    this.retval.SUCCESS    - success
 *    this.retval.INCOMPLETE - stopped because of an option
 */
createChannelImages(parent, auto_continue)
{
      this.util.addProcessingStepAndStatusInfo("Find start images");

      this.final_win = null;
      this.global.write_processing_log_file = false;  // do not write the log file if we fail very early

      if (auto_continue) {
            console.writeln("AutoContinue, find start images with prefix " + this.ppar.win_prefix);
            this.preprocessed_images = this.findStartImages(true, false, true);
            if (this.preprocessed_images == this.global.start_images.NONE && this.ppar.win_prefix != this.ppar.autocontinue_win_prefix) {
                  console.writeln("AutoContinue, find start images with prefix '" + this.ppar.autocontinue_win_prefix + "'");
                  this.preprocessed_images = this.findStartImages(true, true, true);
            }
      } else {
            // find old images with prefix
            this.preprocessed_images = this.findStartImages(false, false, true);
      }

      if (auto_continue) {
            if (this.preprocessed_images == this.global.start_images.NONE) {
                  this.util.addProcessingStep("No preprocessed images found, processing not started!");
                  var prefix_txt = [ this.ppar.win_prefix, this.ppar.autocontinue_win_prefix ]
                                    .filter((prefix, i, arr) => arr.indexOf(prefix) == i)
                                    .map((prefix) => prefix == "" ? "without a prefix" : "with prefix " + prefix)
                                    .join(" or ");
                  this.autocontinue_error = "<p>No start images found " + prefix_txt + ".</p>" +
                                            "<p>If start images have a different prefix, give it in the box next to the AutoContinue button. " +
                                            "If they do not have a prefix, clear the box.</p>";
                  return this.retval.ERROR;
            } else if (this.util.findWindowFromArray(this.global.intermediate_windows)) {
                  this.autocontinue_error = "<p>There are already preprocessed images.</p>" +
                                            "<p>Close or rename old images, or change Window Prefix.</p>";
                  this.util.addProcessingStep("There are already preprocessed images, processing not started!");
                  this.util.addProcessingStep("Close or rename old images before continuing.");
                  return this.retval.ERROR;
            } else if (this.preprocessed_images != this.global.start_images.FINAL
                       && this.util.findWindowFromArray(this.global.final_windows))
            {
                  // Final image would get the same name, fail now instead of at the end of processing
                  var final_id = this.global.final_windows.find((id) => this.util.findWindow(id) != null);
                  this.util.addProcessingStep("There is already a final image " + final_id + ", processing not started!");
                  this.autocontinue_error = "<p>There is already a final image " + final_id + ".</p>" +
                                            "<p>Close or rename old images, or change Window Prefix.</p>";
                  this.util.addProcessingStep("Close or rename old images before continuing.");
                  return this.retval.ERROR;
            }
            if (this.autocontinueExtractsNarrowband()) {
                  if (this.util.findWindow(this.util.ensure_win_prefix("Integration_RGB")) != null) {
                        // Combined narrowband image would get the same name as the start image
                        this.util.addProcessingStep("Start image has the same window prefix, processing not started!");
                        this.autocontinue_error = "<p>Narrowband channels cannot be extracted because image " + this.RGB_color_id + " has the same window prefix.</p>" +
                                                  "<p>Change Window Prefix.</p>";
                        return this.retval.ERROR;
                  }
                  this.extractNarrowbandFromRGB(this.RGB_color_id);
            }
      } else {
            if (this.preprocessed_images != this.global.start_images.NONE
                || this.util.findWindowFromArray(this.global.fixed_windows)
                || this.util.findWindowFromArray(this.global.final_windows))
            {
                  this.util.addProcessingStep("There are already preprocessed images, processing not started!");
                  this.util.addProcessingStep("Close or rename old images before continuing.");
                  return this.retval.ERROR;
            }  
      }

      this.global.write_processing_log_file = true;

      if (this.par.null_processing.val) {
            // Null processing option is selected
            console.writeln("Null processing option is selected.");
            return this.retval.SUCCESS;

      } else if (this.preprocessed_images == this.global.start_images.FINAL) {
            return this.retval.SUCCESS;

      } else if (this.preprocessed_images != this.global.start_images.NONE) {
            this.util.addProcessingStep("Using preprocessed images: " + this.preprocessedName(this.preprocessed_images));
            if (this.preprocessed_images == this.global.start_images.RGB_GC ||
                this.preprocessed_images == this.global.start_images.RGB_HT) 
            {
                  if (this.process_narrowband) {
                        this.util.addProcessingStep("Processing as narrowband images");
                  } else {
                        /* No L files, assume color. */
                        this.util.addProcessingStep("Processing as color image from preprocessed RGB image");
                  }
                  this.is_color_files = true;
            }
            if (this.par.force_new_mask.val) {
                  this.setNewMaskWindow(null);
            } else {
                  /* Check if we already have a mask. It can be from previous run or manually created. */
                  this.setNewMaskWindow(this.util.findWindow(this.ppar.win_prefix + "AutoMask"));
            }
            if (this.process_narrowband && this.local_narrowband_mapping == 'Auto') {
                  this.findAutoMappingForIntegratedImages(this.preprocessed_images);
            }
            if (this.local_RGB_stars) {
                  if (this.R_id == null || this.G_id == null || this.B_id == null) {
                        this.util.throwFatalError("RGB stars option is selected but no R, G, B images found.");
                  }
            }
            this.util.progressFileOpen();
            return this.retval.SUCCESS;

      } else {
            // Here we have this.preprocessed_images == this.global.start_images.NONE
            this.util.addProcessingStepAndStatusInfo("Create channel images");

            if (this.par.generate_masters_only.val) {
                  // Generate master calibration files only, no lights needed
                  this.util.setOutputRootDir(this.calibrate.getOutputDirFromCalibrationFiles());
                  this.util.ensureDir(this.global.outputRootDir);
                  this.util.ensureDir(this.util.combinePath(this.global.outputRootDir, this.global.AutoOutputDir));       // For temp files during processing
                  this.util.ensureDir(this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir));    // For AutoIntegrate.log
                  this.util.progressFileOpen();
                  this.calibrate.calibrateEngine(null);
                  return this.retval.INCOMPLETE;
            }

            /* Open dialog files and run ImageAnalysis on them
             * to assigns SSWEIGHT.
             */
            var fileNames;
            if (this.lightFileNames == null) {
                  this.global.lightFileNames = this.openImageFiles("Lights", true, false, false);
                  this.lightFileNames = this.filterFilesForFastMode(this.global.lightFileNames, false, this.global.pages.LIGHTS);
                  this.lightFileNames = this.limitLightFiles(this.lightFileNames, false);
                  this.util.addProcessingStep("Get files from dialog");
            }
            if (this.lightFileNames == null) {
                  this.global.write_processing_log_file = false;
                  console.writeln("No files to process");
                  return this.retval.ERROR;
            }

            this.guiUpdatePreviewFilename(this.lightFileNames[0]);

            // We keep track of extensions added to the file names
            // If we need to original file names we can subtract
            // added extensions.
            var filename_postfix = '';

            /* Get path to current directory. */
            this.util.setOutputRootDir(this.util.getOutputDir(this.lightFileNames[0]));
            console.writeln("createChannelImages, using outputRootDir ", this.global.outputRootDir);


            this.util.ensureDir(this.global.outputRootDir);
            this.util.ensureDir(this.util.combinePath(this.global.outputRootDir, this.global.AutoOutputDir));
            this.util.ensureDir(this.util.combinePath(this.global.outputRootDir, this.global.AutoProcessedDir));
            this.util.progressFileOpen();

            if (this.global.get_flowchart_data) {
                  // Filter files for this.global.get_flowchart_data.
                  this.lightFileNames = this.flowchartFilterFiles(this.lightFileNames, this.global.pages.LIGHTS);
            }

            if (!this.par.image_weight_testing.val && this.par.early_PSF_check.val) {
                  /* Remove bad files. */
                  this.lightFileNames = this.filterBadPSFImages(this.lightFileNames);
                  if (!this.par.fast_mode.val && !this.global.get_flowchart_data) {
                        // We did filtering for real data set, save the list
                        this.global.lightFileNames = this.lightFileNames;
                  }
                  if (this.lightFileNames.length == 0) {
                        this.util.addCriticalStatus("No files to process after filtering bad PSF images");
                        return this.retval.ERROR;
                  }
            }

            var filtered_lights = this.getFilterFiles(this.lightFileNames, this.global.pages.LIGHTS, '', false, true);
            if (!this.par.image_weight_testing.val
                && !this.par.debayer_only.val
                && !this.par.binning_only.val
                && !this.par.extract_channels_only.val
                && !this.par.integrate_only.val
                && !this.par.calibrate_only.val)
            {
                  if (filtered_lights.error_text != "") {
                        this.util.throwFatalError(filtered_lights.error_text);
                  }
                  this.checkSPCCFilterSet(filtered_lights);
                  if (this.isCustomMapping(filtered_lights.narrowband)) {
                        // Do a check round in custom mapping to verify that all needed
                        // channels have files.
                        // We exit with fatal error if some files are missing
                        // If we have Auto mapping, find filters available and
                        // try to find a mapping for them
                        if (this.local_narrowband_mapping == 'Auto') {
                              this.findAutoMappingForLights(filtered_lights);
                        }
                        // Check files with the current mapping
                        this.global.write_processing_log_file = false;
                        this.customMapping(null, filtered_lights);
                        this.global.write_processing_log_file = true;
                  }
            }

            if (this.local_RGB_stars) {
                  if (!this.isAllRGBImages(filtered_lights)) {
                        this.util.throwFatalError("RGB stars option is selected but not all RGB channels found.");
                  }
            }

            if (this.par.extract_channels_only.val && this.par.extract_channel_mapping.val == 'None') {
                  this.util.throwFatalError("Extract channels only is selected but Extract channels option is " + this.par.extract_channel_mapping.val);
            }

            if (this.par.comet_align.val) {
                  if (this.firstDateFileInfo == null || this.lastDateFileInfo == null) {
                        this.util.throwFatalError("No first and last images for comet alignment. Maybe DATE-OBS is missing from image metadata.");
                  }
                  if (this.par.comet_first_xy.val == "" || this.par.comet_last_xy.val == "") {
                        this.util.throwFatalError("No first and last image coordinates for comet alignment.");
                  }
            }

            /********************************************************************
             * Calibrate
             *
             * Run image calibration if we have calibration frames.
             *********************************************************************/
            var calibrateInfo = this.calibrate.calibrateEngine(filtered_lights);
            this.lightFileNames = calibrateInfo[0];
            filename_postfix = filename_postfix + calibrateInfo[1];
            this.guiUpdatePreviewFilename(this.lightFileNames[0]);

            if (this.par.calibrate_only.val) {
                  return(this.retval.INCOMPLETE);
            }

            if (filename_postfix != '') {
                  // We did run calibration, filter again with calibrated lights
                  var filtered_files = this.getFilterFiles(this.lightFileNames, this.global.pages.LIGHTS, filename_postfix, false, true);
            } else {
                  // Calibration was not run
                  var filtered_files = filtered_lights;
            }
            if (filtered_files.allfilesarr[this.channels.C].files.length == 0) {
                  this.is_color_files = false;
            } else {
                  this.is_color_files = true;
            }

            fileNames = this.lightFileNames;

            if (this.par.start_from_imageintegration.val 
                || this.par.image_weight_testing.val
                || this.par.cropinfo_only.val) 
            {
                  var skip_early_steps = true;
            } else {
                  var skip_early_steps = false;
            }

            // With integrated master images, like WBPP master lights, skip steps that are
            // meant for single light frames. ImageAnalysis is still run to get median
            // FWHM and StarAlignment to align masters from different filters.
            var master_lights = this.isMasterLightFiles(this.lightFileNames);
            if (master_lights) {
                  this.util.addProcessingStep("Light files are integrated master images, skipping CosmeticCorrection, Debayer and GC on light images");
            }

            /********************************************************************
             * Binning
             * 
             * Run binning for each file.
             * Output is *_b<n>.xisf files.
             ********************************************************************/
            if (this.par.binning.val > 0 && !skip_early_steps) {
                  if (this.is_color_files) {
                        this.util.addProcessingStep("No binning for color files");
                  } else {
                        var fileProcessedStatus = this.getFileProcessedStatus(fileNames, this.getBinningPostfix());
                        if (fileProcessedStatus.unprocessed.length == 0) {
                              var node = this.flowchart.flowchartOperation("Binning");
                              fileNames = fileProcessedStatus.processed;
                              this.engine_end_process(node);     // Update procesing time
                        } else {
                              let processedFileNames = this.runBinningOnLights(fileProcessedStatus.unprocessed, filtered_files);
                              fileNames = processedFileNames.concat(fileProcessedStatus.processed);
                        }
                        filename_postfix = filename_postfix + this.getBinningPostfix();
                        this.guiUpdatePreviewFilename(fileNames[0]);
                  }
            } else if (this.par.binning_only.val) {
                  this.util.throwFatalError("Binning only set but no binning done, binning " + this.par.binning.val + " binning resample factor " + this.par.binning_resample.val);
            }
            this.util.runGarbageCollection();
            if (this.par.binning_only.val) {
                  console.writeln("Binning only, stop");
                  return this.retval.INCOMPLETE;
            }

            /********************************************************************
             * CosmeticCorrection
             * 
             * Run CosmeticCorrection for each file.
             * Output is *_cc.xisf files.
             ********************************************************************/
            if (this.par.skip_cosmeticcorrection.val) {
                  var do_cosmeticcorrection = false;
            } else if (skip_early_steps || master_lights) {
                  var do_cosmeticcorrection = false;
            } else if (this.par.use_fastintegration.val && this.par.fastintegration_skip_cosmeticcorrection.val) {
                  var do_cosmeticcorrection = false;
            } else {
                  var do_cosmeticcorrection = true;
            }
            if (do_cosmeticcorrection) {
#ifdef LDD_IN_V8
                  if (this.par.fix_column_defects.val || this.par.fix_row_defects.val) {
#else
                  if (0) {
#endif
                        var ccFileNames = [];
                        var ccInfo = this.runLinearDefectDetection(fileNames);
                        for (var i = 0; i < ccInfo.length; i++) {
                              var fileProcessedStatus = this.getFileProcessedStatus(ccInfo[i].ccFileNames, '_cc');
                              if (fileProcessedStatus.unprocessed.length == 0) {
                                    var node = this.flowchart.flowchartOperation("CosmeticCorrection");
                                    ccFileNames = ccFileNames.concat(fileProcessedStatus.processed);
                                    this.engine_end_process(node);     // Update procesing time
                              } else {
                                    this.util.addProcessingStep("run CosmeticCorrection for linear defect file group " + i + ", " + fileProcessedStatus.unprocessed.length + " files");
                                    let processedFileNames = this.runCosmeticCorrection(fileProcessedStatus.unprocessed, ccInfo[i].ccDefects, this.is_color_files);
                                    ccFileNames = ccFileNames.concat(processedFileNames, fileProcessedStatus.processed);
                              }
                        }
                        fileNames = ccFileNames;
                        this.guiUpdatePreviewFilename(fileNames[0]);
                  } else {
                        var defects = [];
                        /* Run CosmeticCorrection for each file.
                        * Output is *_cc.xisf files.
                        */
                        var fileProcessedStatus = this.getFileProcessedStatus(fileNames, '_cc');
                        if (fileProcessedStatus.unprocessed.length == 0) {
                              var node = this.flowchart.flowchartOperation("CosmeticCorrection");
                              fileNames = fileProcessedStatus.processed;
                              this.engine_end_process(node);     // Update procesing time
                        } else {
                              let processedFileNames = this.runCosmeticCorrection(fileProcessedStatus.unprocessed, defects, this.is_color_files);
                              fileNames = processedFileNames.concat(fileProcessedStatus.processed);
                        }
                        this.guiUpdatePreviewFilename(fileNames[0]);
                  }
                  filename_postfix = filename_postfix + '_cc';
            }
            this.util.runGarbageCollection();

            /********************************************************************
             * Debayer
             * 
             * Debayer OSC/RAW images
             * Output is *_d.xisf files.
             ********************************************************************/
            if (this.is_color_files && this.local_debayer_pattern != 'None' && !skip_early_steps && !master_lights) {
                  /* After cosmetic correction we need to debayer
                   * OSC/RAW images
                   */
                  var fileProcessedStatus = this.getFileProcessedStatus(fileNames, '_d');
                  if (fileProcessedStatus.unprocessed.length == 0) {
                        var node = this.flowchart.flowchartOperation("Debayer");
                        fileNames = fileProcessedStatus.processed;
                        this.engine_end_process(node);     // Update procesing time
                  } else {
                        let processedFileNames = this.debayerImages(fileProcessedStatus.unprocessed);
                        fileNames = processedFileNames.concat(fileProcessedStatus.processed);
                  }
                  filename_postfix = filename_postfix + '_d';
                  this.guiUpdatePreviewFilename(fileNames[0]);
            }
            this.util.runGarbageCollection();

            /********************************************************************
             * Banding reduction
             * 
             * Banding reduction for color/OSC/DSLR files.
             * Output is *_cb.xisf files.
             ********************************************************************/
            if (this.par.banding_reduction.val) {
                  var fileProcessedStatus = this.getFileProcessedStatus(fileNames, '_cb');
                  if (fileProcessedStatus.unprocessed.length == 0) {
                        var node = this.flowchart.flowchartOperation("BandingReduction");
                        fileNames = fileProcessedStatus.processed;
                        this.engine_end_process(node);     // Update procesing time
                  } else {
                        let processedFileNames = this.bandingEngineForImages(fileProcessedStatus.unprocessed);
                        fileNames = processedFileNames.concat(fileProcessedStatus.processed);
                  }
                  filename_postfix = filename_postfix + '_cb';
                  this.guiUpdatePreviewFilename(fileNames[0]);
            }
            this.util.runGarbageCollection();

            if (this.is_color_files && this.par.debayer_only.val) {
                  return this.retval.INCOMPLETE;
            }

            /********************************************************************
             * Extract channels
             * 
             * Extract channels from color/OSC/DSLR files. As a result
             * we get a new file list with channel files.
             ********************************************************************/
            if (this.par.extract_channel_mapping.val != 'None' && this.is_color_files && !skip_early_steps) {
                  // Extract channels from color/OSC/DSLR files. As a result
                  // we get a new file list with channel files.
                  fileNames = this.extractChannels(fileNames);
                  this.guiUpdatePreviewFilename(fileNames[0]);

                  // We extracted channels, filter again with extracted channels
                  console.writeln("Filter again with extracted channels")
                  filename_postfix = '';
                  this.is_color_files = false;
                  this.channels_extracted = true;
                  filtered_files = this.getFilterFiles(fileNames, this.global.pages.LIGHTS, filename_postfix);
                  // Auto drizzle and Auto local normalization need files for the extracted channels
                  filtered_lights = filtered_files;
                  console.writeln("Continue with mono processing")
            }
            this.util.runGarbageCollection();
            if (this.par.extract_channels_only.val) {
                  return this.retval.INCOMPLETE;
            }

            /********************************************************************
             * GradientCorrection
             * 
             * Run GradientCorrection for each file.
             * Output is *_GC.xisf files.
             ********************************************************************/
            if (this.par.GC_on_lights.val && !skip_early_steps && !master_lights) {
                  let postfix = '_GC';
                  var fileProcessedStatus = this.getFileProcessedStatus(fileNames, postfix);

                  if (fileProcessedStatus.unprocessed.length == 0) {
                        var node = this.flowchart.flowchartOperation(this.getGradientCorrectionName());
                        fileNames = fileProcessedStatus.processed;
                        this.engine_end_process(node);     // Update procesing time
                  } else {
                        let processedFileNames = this.runGradientCorrectionOnLights(fileProcessedStatus.unprocessed);
                        fileNames = processedFileNames.concat(fileProcessedStatus.processed);
                  }
                  filename_postfix = filename_postfix + postfix;
                  this.guiUpdatePreviewFilename(fileNames[0]);
            }

            /********************************************************************
             * ImageAnalysis
             * 
             * Run ImageAnalysis that assigns SSWEIGHT for each file.
             * We overwite existing .xisf files (old: Output is *_a.xisf files.)
             ********************************************************************/
            this.image_quality = null;
            var imageanalysis_count = fileNames.length;
            if (!this.par.skip_imageanalysis.val 
                && !this.par.start_from_imageintegration.val
                && !this.par.cropinfo_only.val) 
            {
                  /* Run ImageAnalysis that assigns SSWEIGHT for each file.
                   * We overwite existing .xisf files (old: Output is *_a.xisf files.)
                   */
                  if (this.par.image_weight_testing.val) {
                        var names_and_weights = this.runImageAnalysis(fileNames);
                  } else {
                        if (this.par.use_fastintegration.val && this.par.fastintegration_fast_imageanalysis.val) {
                              // Cannot use previously processed files.
                              var fileProcessedStatus = { processed: [], unprocessed: fileNames };
                        } else {
                              var fileProcessedStatus = this.getFileProcessedStatus(fileNames, '' /* '_a' */);
                        }
                        if (fileProcessedStatus.unprocessed.length == 0) {
                              var node = this.flowchart.flowchartOperation("ImageAnalysis");
                              var names_and_weights = { filenames: fileProcessedStatus.processed, ssweights: [], postfix: '' /* '_a' */ };
                              this.engine_end_process(node);     // Update procesing time
                        } else {
                              var names_and_weights = this.runImageAnalysis(fileProcessedStatus.unprocessed);
                              names_and_weights.filenames = names_and_weights.filenames.concat(fileProcessedStatus.processed);
                        }
                  }
                  filename_postfix = filename_postfix + names_and_weights.postfix;
            } else {
                  var names_and_weights = { filenames: fileNames, ssweights: [], postfix: '' };
            }
            this.util.runGarbageCollection();

            /********************************************************************
             * Find file with best SSWEIGHT to be used
             * as a reference image in StarAlign.
             * Also possible file list filtering is done.
             ********************************************************************/
            var retarr = this.findBestSSWEIGHT(parent, names_and_weights, filename_postfix);
            if (this.par.use_processed_files.val && this.global.star_alignment_image != null) {
                  console.writeln("Switching best image to already used star alignment image " + this.global.star_alignment_image);
                  this.global.best_image = this.global.star_alignment_image;
            } else {
                  this.global.best_image = retarr[0];
            }
            fileNames = retarr[1];
            this.recordImageQuality(filtered_lights, imageanalysis_count);
            this.util.runGarbageCollection();

            if (this.gui && !this.global.get_flowchart_data) {
                  this.gui.setBestImageInTreeBox(parent, parent.treeBox[this.global.pages.LIGHTS], this.global.best_image, filename_postfix);
            }

            if (this.par.image_weight_testing.val) {
                  return this.retval.INCOMPLETE;
            }

            // Median FWHM is measured, decide drizzle before StarAlignment generates drizzle data
            this.resolveAutoDrizzle(filtered_lights, fileNames);

            /********************************************************************
             * StarAlignment
             * 
             * Run StarAlignment for each file.
             * Output is *_r.xisf files.
             ********************************************************************/
            if (!this.par.start_from_imageintegration.val
                && !this.par.cropinfo_only.val
                && !this.par.comet_align.val
                && !this.par.use_fastintegration.val) 
            {
                  var fileProcessedStatus = this.getFileProcessedStatus(fileNames, '_r');
                  if (fileProcessedStatus.unprocessed.length == 0) {
                        var node = this.flowchart.flowchartOperation("StarAlignment");
                        this.alignedFiles = fileProcessedStatus.processed;
                        this.engine_end_process(node);     // Update procesing time
                  } else {
                        let processedFileNames = this.runStarAlignment(fileProcessedStatus.unprocessed, this.global.best_image);
                        this.alignedFiles = processedFileNames.concat(fileProcessedStatus.processed);
                  }
                  filename_postfix = filename_postfix + '_r';
                  this.guiUpdatePreviewFilename(this.alignedFiles[0]);
            } else {
                  this.alignedFiles = fileNames;
            }
            this.util.runGarbageCollection();

            /********************************************************************
             * Remove stars from lights
             * 
             * Remove stars from light files.
             * Output is *_starless.xisf files.
             ********************************************************************/
            if (this.par.remove_stars_light.val
                && !this.par.start_from_imageintegration.val
                && !this.par.cropinfo_only.val)
            {
                  var fileProcessedStatus = this.getFileProcessedStatus(this.alignedFiles, '_starless');
                  if (fileProcessedStatus.unprocessed.length == 0) {
                        var node = this.flowchart.flowchartOperation("Remove stars");
                        this.alignedFiles = fileProcessedStatus.processed;
                        this.engine_end_process(node);     // Update procesing time
                  } else {
                        let processedFileNames = this.removeStarsFromLights(fileProcessedStatus.unprocessed);
                        this.alignedFiles = processedFileNames.concat(fileProcessedStatus.processed);
                  }
                  filename_postfix = filename_postfix + '_starless';
                  this.guiUpdatePreviewFilename(this.alignedFiles[0]);
            }

            /********************************************************************
             * CometAlignment
             * 
             * Run CometAlignment for each file.
             * Output is *_ca.xisf files.
             ********************************************************************/
            if (!this.par.start_from_imageintegration.val
                && !this.par.cropinfo_only.val
                && this.par.comet_align.val) 
            {
                  this.alignedFiles = this.runCometAlignment(this.alignedFiles, filename_postfix);
                  filename_postfix = filename_postfix + '_ca';
                  this.guiUpdatePreviewFilename(this.alignedFiles[0]);
                  this.util.runGarbageCollection();
            }

            /********************************************************************
             *  Find files for each L, R, G, B, H, O and S channels, or color files.
             ********************************************************************/
            this.findLRGBchannels(parent, this.alignedFiles, filename_postfix);

            if (this.par.start_from_imageintegration.val || this.par.cropinfo_only.val) {
                  /* We start from *_r.xisf files that are normally in AutoOutput
                   * subdirectory. So in the this.global.outputRootDir we replace AutoOutput
                   * with . (dot). In normal setup this will put output files
                   * to a correct AutoProcessed subdirectory.
                   */
                  console.writeln("Option start_from_imageintegration or cropinfo_only selected, fix output directory");
                  console.writeln("Current outputRootDir " + this.global.outputRootDir);

                  this.util.setOutputRootDir(this.util.normalizePath(this.global.outputRootDir.replace("AutoOutput", ".")));

                  console.writeln("Fixes outputRootDir " + this.global.outputRootDir);
            }
            if (this.par.cropinfo_only.val) {
                  return this.retval.INCOMPLETE;
            }

            // Decide local normalization for each filter before ImageIntegration
            this.resolveAutoLocalNormalization(filtered_lights);

            /********************************************************************
             * ImageIntegration
             *
             * Run ImageIntegration for each channel.
             * Output is Integration_*.xisf files.
             ********************************************************************/
            if (this.C_images.images.length == 0) {
                  /* We have LRGB files. */
                  if (!this.par.monochrome_image.val) {
                        if (this.is_luminance_images) {
                              this.util.addProcessingStepAndStatusInfo("Processing as LRGB files");
                        } else {
                              this.util.addProcessingStepAndStatusInfo("Processing as RGB files");
                        }
                  } else {
                        this.util.addProcessingStepAndStatusInfo("Processing as monochrome files");
                  }
                  this.is_color_files = false;


                  this.flowchart.flowchartParentBegin("Channels");
                  if (this.is_luminance_images) {
                        this.L_id = this.runChannelIntegration(this.L_images, 'L');
                        // Make a copy of the luminance image so we do not
                        // change the original image. Original image may be
                        // needed in AutoContinue.
                        this.luminance_id = this.copyToMapIf(this.L_id);
                        this.cropImageIf(this.luminance_id);
                  }

                  if (!this.par.monochrome_image.val) {
                        this.R_id = this.runChannelIntegration(this.R_images, 'R');
                        this.G_id = this.runChannelIntegration(this.G_images, 'G');
                        this.B_id = this.runChannelIntegration(this.B_images, 'B');
                        this.H_id = this.runChannelIntegration(this.H_images, 'H');
                        this.S_id = this.runChannelIntegration(this.S_images, 'S');
                        this.O_id = this.runChannelIntegration(this.O_images, 'O');

                        this.util.windowShowif(this.R_id);
                        this.util.windowShowif(this.G_id);
                        this.util.windowShowif(this.B_id);
                        this.util.windowShowif(this.H_id);
                        this.util.windowShowif(this.S_id);
                        this.util.windowShowif(this.O_id);
                  }
                  this.flowchart.flowchartParentEnd("Channels");

            } else {
                  /* We have color files. */
                  this.util.addProcessingStepAndStatusInfo("Processing as color files");
                  this.flowchart.flowchartParentBegin("RGB");
                  this.RGB_color_id = this.runChannelIntegration(this.C_images, 'RGB');
                  this.flowchart.flowchartParentEnd("RGB");
            }
            return this.retval.SUCCESS;
      }
}

/* Create  a mask from linear image. This function
 * used to create temporary masks.
 */
createNewTempMaskFromLinearWin(imgWin, is_color)
{
      console.writeln("createNewTempMaskFromLinearWin from " + imgWin.mainView.id);
      this.flowchart.flowchartMaskBegin("New mask");
      this.global.creating_mask = true;

      var winCopy = this.util.copyWindowEx(imgWin, imgWin.mainView.id + "_tmp", true);

      /* Run HistogramTransform based on auto stretch because mask should be non-linear. */
      winCopy = this.runHistogramTransform(winCopy, is_color, 'mask');

      /* Create mask.
       */
      var maskWin = this.newMaskWindow(winCopy, imgWin.mainView.id + "_mask", true);

      this.util.closeOneWindow(winCopy);
      this.flowchart.flowchartMaskEnd("New mask");
      this.global.creating_mask = false;

      return maskWin;
}

/* Ensure we have a mask to be used for LRGB processing. Used for example
 * for noise reduction and sharpening. We use luminance image as
 * mask.
 */
LRGBEnsureMaskEx(L_id_for_mask, stretched)
{
      this.util.addProcessingStepAndStatusInfo("LRGB ensure mask");

      if (L_id_for_mask != null) {
            /* We have a new image for the mask so create a new mask. */
            this.setNewMaskWindow(null);
      }
      if (this.winIsValid(this.mask_win)) {
            /* We already have a mask. */
            this.util.addProcessingStep("Use existing mask " + this.mask_win.mainView.id);
      } else {
            var L_win;
            this.flowchart.flowchartMaskBegin("New mask");
            this.global.creating_mask = true;
            if (L_id_for_mask != null) {
                  this.util.addProcessingStep("Using image " + L_id_for_mask + " for a mask");
                  L_win = this.util.copyWindowEx(ImageWindow.windowById(L_id_for_mask), this.ppar.win_prefix + "L_win_mask", true);
                  if (!stretched) {
                        L_win = this.runHistogramTransform(L_win, false, 'mask');
                  }
            } else if (this.preprocessed_images == this.global.start_images.L_RGB_HT) {
                  /* We have run HistogramTransformation. */
                  this.util.addProcessingStep("Using image " + this.L_HT_start_win.mainView.id + " for a mask");
                  L_win = this.util.copyWindow(this.L_HT_start_win, this.ppar.win_prefix + "L_win_mask");
            } else {
                  if (this.preprocessed_images == this.global.start_images.L_R_G_B_GC) {
                        /* We have gradient corrected from L. */
                        this.util.addProcessingStep("Using image " + this.L_GC_start_win.mainView.id + " for a mask");
                        L_win = ImageWindow.windowById(this.L_GC_start_win.mainView.id);
                  } else {
                        if (this.luminance_id) {
                              this.util.addProcessingStep("Using image " + this.luminance_id + " for a mask");
                              L_win = ImageWindow.windowById(this.luminance_id);
                        } else {
                              this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                              this.util.throwFatalError("No luminance image id for a mask");
                        }
                  }
                  L_win = this.util.copyWindowEx(L_win, this.ppar.win_prefix + "L_win_mask", true);

                  /* Run HistogramTransform based on auto stretch because mask should be non-linear. */
                  L_win = this.runHistogramTransform(L_win, false, 'mask');
            }
            /* Create mask.
             */
            this.setNewMaskWindow(this.newMaskWindow(L_win, this.ppar.win_prefix + "AutoMask", false));
            this.util.closeOneWindowById(L_win.mainView.id);
            this.flowchart.flowchartMaskEnd("New mask");
            this.global.creating_mask = false;
      }
}

LRGBEnsureMask(L_id_for_mask)
{
      this.LRGBEnsureMaskEx(L_id_for_mask, false);
}

/* Ensure we have mask for color processing. Mask is needed also in non-linear
 * so we do a separate this.runHistogramTransform here.
 */
colorEnsureMask(color_img_id, RGBstretched, force_new_mask)
{
      this.util.addProcessingStepAndStatusInfo("Color ensure mask");

      if (force_new_mask) {
            this.setNewMaskWindow(null);
      }

      if (this.winIsValid(this.mask_win)) {
            /* We already have a mask. */
            this.util.addProcessingStep("Use existing mask " + this.mask_win.mainView.id);
      } else {
            this.flowchart.flowchartMaskBegin("New mask");
            this.global.creating_mask = true;
            var color_win = ImageWindow.windowById(color_img_id);
            this.util.addProcessingStep("Using image " + color_img_id + " for a mask");
            var color_win_copy = this.util.copyWindowEx(color_win, "color_win_mask", true);

            if (!RGBstretched) {
                  /* Run HistogramTransform based on autostretch because mask should be non-linear. */
                  color_win_copy = this.runHistogramTransform(color_win_copy, true, 'mask');
            }

            /* Create mask.
             */
            this.setNewMaskWindow(this.newMaskWindow(color_win_copy, this.ppar.win_prefix + "AutoMask", false));
            this.util.closeOneWindowById(color_win_copy.mainView.id);
            this.flowchart.flowchartMaskEnd("New mask");
            this.global.creating_mask = false;
      }
      console.writeln("colorEnsureMask done");
}

delinearizeImage(imgWin, txt)
{
      var median = imgWin.mainView.computeOrFetchProperty("Median");
      console.writeln("delinearizeImage, median " + median.at(0));
      this.runPixelMathSingleMappingEx(imgWin.mainView.id, txt != null ? txt : "delinearize", "mtf(" + median.at(0) + ", $T)", false, null, false, true);
      var median2 = imgWin.mainView.computeOrFetchProperty("Median");
      console.writeln("delinearizeImage, median after delinearize " + median2.at(0));
      return median;
}

relinearizeImage(imgWin, median, txt)
{
      console.writeln("relinearizeImage, median " + median.at(0));
      this.runPixelMathSingleMappingEx(imgWin.mainView.id, txt != null ? txt : "relinearize", "mtf(" + (1 - median.at(0)) + ", $T)", false, null, false, true);
}

// Optionally smoothen background after stretch and before gradient correction
smoothBackgroundBeforeGC(win, val_perc, linear_data)
{
      var delinearize = false;

      if (val_perc == 0) {
            return;
      }
      if (val_perc < 1) {
            console.writeln("smoothBackgroundBeforeGC, value " + val_perc + " is below 1 so using it as an absolute value");
            if (linear_data) {
                  console.writeln("smoothBackgroundBeforeGC, linear data so delinearize to use absolute value");
                  var delinearize = true;
            }
            val = val_perc;
      } else {
            console.writeln("smoothBackgroundBeforeGC, percentage " + val_perc);
            let adjust = this.getAdjustPoint(win, val_perc);
            var val = adjust.normalizedAdjustPoint;
            console.writeln("smoothBackgroundBeforeGC, value " + val);
      }
      if (delinearize) {
            this.util.add_test_image(win.mainView.id, "smoothBackgroundBeforeGC_before_delinearize", this.par.debug.val);
            /* Smoothing value is in scale 0..1 so use linear image for smoothing. */
            var median = this.delinearizeImage(win);
            this.util.add_test_image(win.mainView.id, "smoothBackgroundBeforeGC_after_delinearize", this.par.debug.val);
      }
      this.smoothBackground(win, val, 0.5);
      if (delinearize) {
            this.util.add_test_image(win.mainView.id, "smoothBackgroundBeforeGC_after_smoothing", this.par.debug.val);
            this.relinearizeImage(win, median);
            this.util.add_test_image(win.mainView.id, "smoothBackgroundBeforeGC_after_redelinearize", this.par.debug.val);
      }
}

/* Process L image
 *
 * optionally run GC on L image
 * by default run noise reduction on L image using a mask
 * run histogram transformation on L to make in non-linear
 * by default run noise reduction on L image using a mask
 */
processLimage(RGBmapping)
{
      this.util.addProcessingStepAndStatusInfo("Process L image");

      /* LRGB files */
      if (this.preprocessed_images == this.global.start_images.L_RGB_HT) {
            /* We have run HistogramTransformation. */
            this.util.addProcessingStep("Start from image " + this.L_HT_start_win.mainView.id);
            this.L_processed_HT_win = this.util.copyWindow(this.L_HT_start_win, this.ppar.win_prefix + "Integration_L_HT");
            this.L_processed_HT_id = this.L_processed_HT_win.mainView.id;
      } else {
            if (this.preprocessed_images == this.global.start_images.L_R_G_B_GC) {
                  /* We have gradient corrected from L. */
                  this.util.addProcessingStep("Start from image " + this.L_GC_start_win.mainView.id);
                  let win = this.util.copyWindow(this.L_GC_start_win, this.ppar.win_prefix + "Integration_L_processed");
                  this.L_processed_id = win.mainView.id;
                  // Start image is linear even if the L image used in mapping was stretched
                  RGBmapping.luminance_stretched = false;
            } else {
                  var L_win = ImageWindow.windowById(this.luminance_id);
                  if (!RGBmapping.luminance_stretched) {
                        /* Optionally run GC on L
                        */
                        if (this.par.GC_before_channel_combination.val) {
                              // GC already done
                              this.L_processed_id = this.noGradientCorrectionCopyWin(L_win);
                        } else if (this.par.use_GC_on_L_RGB.val) {
                              // run GC
                              console.writeln("GC L");
                              if (this.par.smoothbackground.val > 0) {
                                    this.smoothBackgroundBeforeGC(L_win, this.par.smoothbackground.val, true);
                              }
                              this.L_processed_id = this.runGradientCorrection(L_win, false);
                        } else {
                              // no GC
                              this.L_processed_id = this.noGradientCorrectionCopyWin(L_win);
                        }
                  } else {
                        // Already stretched in custom mapping, no linear GC
                        this.L_processed_id = this.noGradientCorrectionCopyWin(L_win);
                  }
                  if (this.par.use_RGBNB_Mapping.val) {
                        this.flowchart.flowchartParentBegin("RGB Narrowband mapping");
                        var mapped_L_GC_id = this.RGBNB_Channel_Mapping(this.L_processed_id, 'L', this.par.RGBNB_L_bandwidth.val, this.par.RGBNB_L_mapping.val, this.par.RGBNB_L_BoostFactor.val);
                        mapped_L_GC_id = this.util.windowRename(mapped_L_GC_id, this.util.replacePostfixOrAppend(this.L_processed_id, ["_processed"], "_NB_processed"));
                        this.util.closeOneWindowById(this.L_processed_id);
                        this.L_processed_id = mapped_L_GC_id;
                        this.flowchart.flowchartParentEnd("RGB Narrowband mapping");
                  }
            }

            if (!RGBmapping.combined && !RGBmapping.channel_noise_reduction) {
                  if (this.checkNoiseReduction('L', 'channel')) {
                        /* Noise reduction for L. */
                        this.luminanceNoiseReduction(ImageWindow.windowById(this.L_processed_id), this.mask_win);
                  }
            }
            /* On L image run HistogramTransform to stretch image to non-linear
            */
            this.L_processed_HT_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(this.L_processed_id, ["_processed"], "_HT"));
            if (!RGBmapping.luminance_stretched) {
                  if (this.checkNoiseReduction('L', 'combined')) {
                        this.luminanceNoiseReduction(ImageWindow.windowById(this.L_processed_id), this.mask_win);
                  }
                  if (!this.par.skip_sharpening.val) {
                        if (this.par.use_blurxterminator.val) {
                              this.runBlurXTerminator(ImageWindow.windowById(this.L_processed_id), false);
                        }
                  }
                  if (this.checkNoiseReduction('L', 'processed')) {
                        this.luminanceNoiseReduction(ImageWindow.windowById(this.L_processed_id), this.mask_win);
                  }
                  if (this.par.remove_stars_before_stretch.val || this.remove_stars_for_RGB_stars()) {
                        this.removeStars(
                              ImageWindow.windowById(this.L_processed_id), 
                              true,
                              false,
                              null,
                              null,
                              this.par.unscreen_stars.val);
                        // use starless L image as mask
                        this.LRGBEnsureMask(this.L_processed_id);
                  }
                  if (this.par.bxt_correct_channels.val && this.par.use_blurxterminator.val) {
                        // Run BlurXTerminator on L channel
                        this.runBlurXTerminator(ImageWindow.windowById(this.L_processed_id), true);
                  }
                  if (this.save_processed_images) {
                        this.saveProcessedImage(this.L_processed_id, this.L_processed_id);
                  }
                  if (this.par.save_stretched_starless_channel_images.val) {
                        this.createStarlessChannelImages([this.L_processed_id]);
                  }
                  this.runHistogramTransform(
                              this.util.copyWindow(ImageWindow.windowById(this.L_processed_id), this.L_processed_HT_id), 
                              false,
                              'L');
            } else {
                  if (this.checkNoiseReduction('L', 'processed')) {
                        this.runNoiseReduction(ImageWindow.windowById(this.L_processed_id), this.mask_win, false);
                  }
                  this.util.copyWindow(ImageWindow.windowById(this.L_processed_id), this.L_processed_HT_id);
            }
            if (this.par.remove_stars_stretched.val) {
                  this.removeStars(
                        ImageWindow.windowById(this.L_processed_HT_id), 
                        false,
                        false,
                        null,
                        null,
                        this.par.unscreen_stars.val);
                  // use starless L image as mask
                  this.LRGBEnsureMaskEx(this.L_processed_HT_id, true);
            }

            this.L_processed_HT_win = ImageWindow.windowById(this.L_processed_HT_id);
      }
      if (this.par.use_GC_on_L_RGB_stretched.val) {
            console.writeln("GC L stretched");
            if (this.par.smoothbackground.val > 0) {
                  this.smoothBackgroundBeforeGC(this.L_processed_HT_win, this.par.smoothbackground.val, false);
            }
            this.runGradientCorrection(this.L_processed_HT_win, true);
      }
      if (this.checkNoiseReduction('L', 'nonlinear')) {
            this.runNoiseReduction(this.L_processed_HT_win, this.mask_win, false);
      }
}

copyLinearFitReferenceImage(id)
{
      this.linear_fit_rerefence_id = this.util.ensure_win_prefix(id + "_linear_fit_reference");
      this.util.closeOneWindowById(this.linear_fit_rerefence_id);
      this.util.copyWindow(this.util.findWindow(id), this.linear_fit_rerefence_id);
      this.global.temporary_windows[this.global.temporary_windows.length] = this.linear_fit_rerefence_id;
}

/* Run linear fit in L, R, G and B images based on options set by user.
 */
linearFitLRGBchannels()
{
      var use_linear_fit = this.par.use_linear_fit.val;
      if (use_linear_fit == 'No linear fit') {
            this.util.addProcessingStep("No linear fit");
            return;
      }

      this.util.addProcessingStepAndStatusInfo("Linear fit LRGB channels");
      var node = this.flowchart.flowchartOperation("LinearFit");
      if (this.global.get_flowchart_data) {
            return;
      }

      var linear_fit_luminance_id = null;

      switch (use_linear_fit) {
            case 'Auto':
            case 'Min RGB':
                  var refimage = this.findReferenceImageForLinearFit([ this.red_id, this.green_id, this.blue_id ], 'Min');
                  break;
            case 'Max RGB':
                  var refimage = this.findReferenceImageForLinearFit([ this.red_id, this.green_id, this.blue_id ], 'Max');
                  break;
            case 'Min LRGB':
                  var refimage = this.findReferenceImageForLinearFit([ this.luminance_id, this.red_id, this.green_id, this.blue_id ], 'Min');
                  linear_fit_luminance_id = this.luminance_id;
                  break;
            case 'Max LRGB':
                  var refimage = this.findReferenceImageForLinearFit([ this.luminance_id, this.red_id, this.green_id, this.blue_id ], 'Max');
                  linear_fit_luminance_id = this.luminance_id;
                  break;
            case 'Red':
                  var refimage = this.red_id;
                  break;
            case 'Green':
                  var refimage = this.green_id;
                  break;
            case 'Blue':
                  var refimage = this.blue_id;
                  break;
            case 'Luminance':
                  if (this.luminance_id == null) {
                        this.util.throwFatalError("No luminance image for linear fit");
                  }
                  var refimage = this.luminance_id;
                  linear_fit_luminance_id = this.luminance_id;
                  break;
            default:
                  this.util.throwFatalError("Unknown linear fit option " + use_linear_fit);
      }

      if (refimage == null) {
            this.util.throwFatalError("No reference image for linear fit using " + use_linear_fit + " option.  Check possible incorrect combination of options.");
      }

      this.util.addProcessingStep("Linear fit using " + refimage);
      this.copyLinearFitReferenceImage(refimage);

      this.linearFitArray(refimage, [ linear_fit_luminance_id, this.red_id, this.green_id, this.blue_id ], false);

      this.engine_end_process(node);
}

/* Combine R, G and B images into one RGB image.
 *
 * optionally reduce noise on each separate R, G and B images using a mask
 * run channel combination to create RGB image
 */
combineRGBimageEx(target_name, images)
{
      this.util.addProcessingStepAndStatusInfo("Combine RGB image");

      if (this.checkNoiseReduction('RGB', 'channel') && !this.process_narrowband) {
            this.util.addProcessingStep("Noise reduction on channel images");
            this.flowchart.flowchartParentBegin("Channels");
            for (var i = 0; i < images.length; i++) {
                  this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
                  this.channelNoiseReduction(images[i]);
                  this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
            }
            this.flowchart.flowchartParentEnd("Channels");
      }

      if (this.par.bxt_correct_channels.val && this.par.use_blurxterminator.val) {
            // Run BlurXTerminator on all channels
            this.flowchart.flowchartParentBegin("Channels");
            for (var i = 0; i < images.length; i++) {
                  this.flowchart.flowchartChildBegin(this.findChannelFromName(images[i]));
                  this.runBlurXTerminator(ImageWindow.windowById(images[i]), true);
                  this.flowchart.flowchartChildEnd(this.findChannelFromName(images[i]));
            }
            this.flowchart.flowchartParentEnd("Channels");
      }
      if (this.par.save_processed_channel_images.val) {
            // Save processed channel images before we combine them
            for (var i = 0; i < images.length; i++) {
                  this.saveProcessedImage(images[i], images[i]);
            }
      }
      if (this.par.save_stretched_starless_channel_images.val) {
            this.createStarlessChannelImages(images);
      }

      /* ChannelCombination
       */
      this.util.addProcessingStep("Channel combination using images " + images[0] + "," + images[1] + "," + images[2]);
      var node = this.flowchart.flowchartOperation("ChannelCombination");

      if (images[0] == null || images[1] == null || images[2] == null) {
            this.util.throwFatalError("Cannot combine RGB images, one of the images is null. Check possible incorrect combination of options.");
      }

      var P = new ChannelCombination;
      P.colorSpace = ChannelCombination.RGB;
      P.channels = [ // enabled, id
            [true, images[0]],
            [true, images[1]],
            [true, images[2]]
      ];

      var model_win = ImageWindow.windowById(images[0]);
      var rgb_name = this.util.ensure_win_prefix(target_name);

      console.writeln("combineRGBimageEx, rgb_name " + rgb_name + ", model_win " + images[0]);

      var win = new ImageWindow(
                        model_win.mainView.image.width,     // int width
                        model_win.mainView.image.height,    // int height
                        3,                                  // int numberOfChannels=1
                        32,                                 // int bitsPerSample=32
                        true,                               // bool floatSample=true
                        true,                               // bool color=false
                        rgb_name);                          // const IsoString &id=IsoString()

      this.util.addExecutedProcessScriptAction("newWindow", [model_win.mainView.image.width, model_win.mainView.image.height, 3, 32, true, true, rgb_name]);
      
      if (win.mainView.id != rgb_name) {
            if (this.global.get_flowchart_data) {
                  this.global.flowchartWindows[this.global.flowchartWindows.length] = win.mainView.id;
            } else {
                  this.util.fatalWindowNameFailed("Failed to create window with name " + rgb_name + ", window name is " + win.mainView.id);
            }
      }

      this.copySelectedFITSKeywords(model_win, win);
                  
      win.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(win.mainView);
      win.mainView.endProcess();

      this.printAndSaveProcessValues(P, "", win.mainView.id);
      this.engine_end_process(node, win, "ChannelCombination");

      if (this.global.pixinsight_version_num >= 1080902) {
            win.copyAstrometricSolution(model_win);
      }

      this.setAutoIntegrateVersionIfNeeded(win);
      this.setImagetypKeyword(win, "Master light");
      this.setAutoIntegrateFilters(win.mainView.id, images);

      this.guiUpdatePreviewWin(win);

      return win;
}

/* Combine stars from channel images stored into RGB_stars_image_ids.
 * we use three first images in the array. In case of less than
 * three images the last image is copied to make three images.
 */
combineRGBStars(RGB_stars_image_ids)
{
      while (RGB_stars_image_ids.length < 3) {
            RGB_stars_image_ids[RGB_stars_image_ids.length] = RGB_stars_image_ids[RGB_stars_image_ids.length-1];
      }
      return this.combineRGBimageEx("Integration_RGB_stars", RGB_stars_image_ids);
}

/* Combine RGB image from this.global this.red_id, this.green_id and this.blue_id images
 * Image is set into this.global variables this.RGB_win and this.RGB_win_id.
 */
combineRGBimage()
{
      this.RGB_win = this.combineRGBimageEx("Integration_RGB_combined", [this.red_id, this.green_id, this.blue_id]);

      this.RGB_win_id = this.RGB_win.mainView.id;
      this.util.addScriptWindow(this.RGB_win_id);
      this.RGB_win.show();

      return this.RGB_win;
}

extractRGBchannel(RGB_id, channel, from_lights)
{
      this.util.addProcessingStepAndStatusInfo("Extract " + channel + " from " + RGB_id);
      if (!from_lights) {
            var node = this.flowchart.flowchartOperation("ChannelExtraction " + channel);
      } else {
            var node = null;
      }

      var sourceWindow = this.util.findWindow(RGB_id);
      var P = new ChannelExtraction;
      P.colorSpace = ChannelExtraction.RGB;
      P.sampleFormat = ChannelExtraction.SameAsSource;
      switch (channel) {
            case 'R':
                  P.channels = [ // enabled, id
                        [true, ""],       // R
                        [false, ""],      // G
                        [false, ""]       // B
                  ];
                  break;
            case 'G':
                  P.channels = [ // enabled, id
                        [false, ""],      // R
                        [true, ""],       // G
                        [false, ""]       // B
                  ];
                  break;
            case 'B':
                  P.channels = [ // enabled, id
                        [false, ""],      // R
                        [false, ""],      // G
                        [true, ""]        // B
                  ];
                  break;
      }

      sourceWindow.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(sourceWindow.mainView);
      var targetWindow = ImageWindow.activeWindow;
      sourceWindow.mainView.endProcess();

      this.engine_end_process(node, targetWindow, "ChannelExtraction " + channel, false);

      return targetWindow.mainView.id;
}

/* Map narrowband channels to RGB image. We try to remove continuum from
 * narrowband image before mapping.
 */
RGBNB_Channel_Mapping(RGB_id, channel, channel_bandwidth, mapping, BoostFactor)
{
      console.writeln("RGBNB channel " + channel + " mapping " + RGB_id);
      this.flowchart.flowchartChildBegin(channel);

      if (channel == 'L') {
            var L_win_copy = this.util.copyWindow(this.util.findWindow(RGB_id), this.util.ensure_win_prefix(RGB_id + "_RGBNBcopy"));
            var channelId = L_win_copy.mainView.id;
      } else {
            var channelId = this.extractRGBchannel(RGB_id, channel);
      }

      switch (mapping) {
            case 'H':
                  var NB_id = this.H_id;
                  var NB_bandwidth = this.par.RGBNB_H_bandwidth.val;
                  break;
            case 'S':
                  var NB_id = this.S_id;
                  var NB_bandwidth = this.par.RGBNB_S_bandwidth.val;
                  break;
            case 'O':
                  var NB_bandwidth = this.par.RGBNB_O_bandwidth.val;
                  var NB_id = this.O_id;
                  break;
            case '':
                  console.writeln("RGBNB, no mapping for channel " + channel);
                  this.flowchart.flowchartChildEnd(channel);
                  return channelId;
            default:
                  this.util.throwFatalError("Invalid NB mapping " + mapping);
      }
      if (NB_id == null) {
            this.util.throwFatalError("Could not find " + mapping + " image for mapping to " + channel);
      }

      this.flowchart.flowchartParentBegin("Mapping");
      this.flowchart.flowchartChildBegin(mapping);

      var NB_images = [ NB_id ];

      this.copyToMapImages(NB_images);
      NB_id = NB_images[0];

      this.cropImageIf(NB_id);

      if (this.par.RGBNB_gradient_correction.val) {
            if (this.par.smoothbackground.val > 0) {
                  this.smoothBackgroundBeforeGC(this.util.findWindow(NB_id), this.par.smoothbackground.val, true);
            }
            NB_id = this.runGradientCorrection(this.util.findWindow(NB_id), true);
      }
      if (this.par.RGBNB_linear_fit.val) {
            var node = this.flowchart.flowchartOperation("LinearFit");
            this.linearFitImage(channelId, NB_id);
            this.engine_end_process(node);
      }
      if (this.isStarRemovalToolSelected()) {
            // this.removeStars(this.util.findWindow(NB_id), true, false, null, null, false);
      }

      this.flowchart.flowchartChildEnd(mapping);
      this.flowchart.flowchartParentEnd("Mapping");

      if (this.par.RGBNB_use_RGB_image.val) {
            var sourceChannelId = RGB_id;
            channel_bandwidth = this.par.RGBNB_R_bandwidth.val;
      } else {
            var sourceChannelId = channelId;
      }

      this.util.addProcessingStepAndStatusInfo("Run " + channel + " mapping using " + NB_id + ", " + 
                        channel + " bandwidth " + channel_bandwidth + ", " + 
                        mapping + " bandwidth " + NB_bandwidth + 
                        " and boost factor " + BoostFactor);
      console.writeln("RGBNB_Channel_Mapping, runPixelMathSingleMapping " + sourceChannelId);
      var mappedChannelId = this.runPixelMathSingleMapping(
                              channelId,
                              "RGBNB:enhanced",
                              "((" + NB_id + " * " + channel_bandwidth + ") - " + 
                              "("+ sourceChannelId + " * " + NB_bandwidth + "))" +
                              " / (" + channel_bandwidth + " - " +  NB_bandwidth + ")");
      mappedChannelId = this.util.windowRename(mappedChannelId, this.ppar.win_prefix + "Integration_" + channel + "_NB_enhanced");
      this.util.findWindow(mappedChannelId).show();
      
      console.writeln("RGBNB_Channel_Mapping, runPixelMathSingleMapping " + mappedChannelId);
      var mappedChannelId2 = this.runPixelMathSingleMapping(
                              mappedChannelId,
                              "RGBNB:combine",
                              channelId + " + ((" + mappedChannelId + " - Med(" + mappedChannelId + ")) * " + 
                              BoostFactor + ")");
      mappedChannelId2 = this.util.windowRename(mappedChannelId2, this.ppar.win_prefix + "Integration_" + channel + "_NB_combine");
      this.util.findWindow(mappedChannelId2).show();
      
      if (this.par.RGBNB_linear_fit.val) {
            var node = this.flowchart.flowchartOperation("LinearFit");
            this.linearFitImage(mappedChannelId2, mappedChannelId);
            this.engine_end_process(node);
      }

      console.writeln("RGBNB_Channel_Mapping, runPixelMathSingleMapping " + mappedChannelId2);
      var mappedChannelId3 = this.runPixelMathSingleMapping(
                                    mappedChannelId2,
                                    "RGBNB:max",
                                    "max(" + mappedChannelId + ", " + mappedChannelId2 + ")");
      console.writeln("RGBNB_Channel_Mapping, runPixelMathSingleMapping " + mappedChannelId3);

      this.util.closeOneWindowById(channelId);
      this.util.closeOneWindowById(NB_id);

      this.iconized_debug_image_ids.push(mappedChannelId);
      this.iconized_debug_image_ids.push(mappedChannelId2);

      this.flowchart.flowchartChildEnd(channel);
      this.util.findWindow(mappedChannelId3).show();

      return mappedChannelId3;
}

doRGBNBmapping(RGB_id)
{
      this.util.addProcessingStepAndStatusInfo("Create mapped channel images from " + RGB_id);
      this.flowchart.flowchartParentBegin("RGB Narrowband mapping");
      var R_mapped = this.RGBNB_Channel_Mapping(RGB_id, 'R', this.par.RGBNB_R_bandwidth.val, this.par.RGBNB_R_mapping.val, this.par.RGBNB_R_BoostFactor.val);
      var G_mapped = this.RGBNB_Channel_Mapping(RGB_id, 'G', this.par.RGBNB_G_bandwidth.val, this.par.RGBNB_G_mapping.val, this.par.RGBNB_G_BoostFactor.val);
      var B_mapped = this.RGBNB_Channel_Mapping(RGB_id, 'B', this.par.RGBNB_B_bandwidth.val, this.par.RGBNB_B_mapping.val, this.par.RGBNB_B_BoostFactor.val);
      this.flowchart.flowchartParentEnd("RGB Narrowband mapping");

      R_mapped = this.util.windowRename(R_mapped, this.ppar.win_prefix + "Integration_R_NB");
      G_mapped = this.util.windowRename(G_mapped, this.ppar.win_prefix + "Integration_G_NB");
      B_mapped = this.util.windowRename(B_mapped, this.ppar.win_prefix + "Integration_B_NB");

      /* Combine RGB image from mapped channel images. */
      this.util.addProcessingStep("Combine mapped channel images to an RGB image");
      var RGB_mapped_id = this.runPixelMathRGBMapping(
                              this.util.replacePostfixOrAppend(RGB_id, ["_processed"], "_NB_processed"),
                              this.util.findWindow(RGB_id),
                              R_mapped,
                              G_mapped,
                              B_mapped);

      this.iconized_debug_image_ids.push(R_mapped);
      this.iconized_debug_image_ids.push(G_mapped);
      this.iconized_debug_image_ids.push(B_mapped);
      this.util.closeOneWindowById(RGB_id);

      return RGB_mapped_id;
}

testRGBNBmapping()
{
      var test_RGB_color_id = null;

      this.flowchart.flowchartReset();
      this.flowchart.flowchartInit();

      this.util.beginLog();

      this.util.addProcessingStep("Test narrowband mapping to RGB");

      this.findIntegratedChannelAndRGBImages(false);

      if (this.RGB_color_id == null) {
            // Try to create color image from channel images
            console.writeln("TestRGBNBmapping, create color image from channel images");
            if (this.R_id != null && this.G_id != null && this.B_id != null) {
                  var images = [this.R_id, this.G_id, this.B_id];
                  this.copyToMapImages(images);
                  this.linearFitArray(images[0], images);
                  if (this.par.use_GC_on_L_RGB.val) {
                        for (var i = 0; i < images.length; i++) {
                              if (this.par.smoothbackground.val > 0) {
                                    this.smoothBackgroundBeforeGC(this.util.findWindow(images[i]), this.par.smoothbackground.val, true);
                              }
                              images[i] = this.runGradientCorrection(this.util.findWindow(images[i]), true);
                        }
                  }
                  var color_win = this.combineRGBimageEx(this.util.ensure_win_prefix("RGBNB_RGB_original"), images);
                  color_win.show();
                  var test_RGB_color_id = color_win.mainView.id;
                  if (this.par.use_background_neutralization.val) {
                        this.runBackgroundNeutralization(color_win);
                  }
                  this.runColorCalibration(color_win, 'linear');
            } else {
                  this.util.throwFatalError("Could not find or create RGB image");
            }
      } else {
            console.writeln("TestRGBNBmapping, use existing color image " + this.RGB_color_id);
            var images = [];
            var test_RGB_color_id = this.RGB_color_id;
            var color_win = this.util.findWindow(test_RGB_color_id);
      }

      this.checkWinFilePathForOutputDir(color_win);

      var test_win = this.util.copyWindow(color_win, this.util.ensure_win_prefix("RGBNB_RGB_mapped"));

      this.doRGBNBmapping(test_win.mainView.id);

      this.util.closeWindowsFromArray(images);

      this.util.addProcessingStep("Narrowband mapping to RGB processing completed");
      this.writeProcessingStepsAndEndLog(null, true, this.ppar.win_prefix + "AutoRGBNB");

      this.flowchart.flowchartDone();
}

RGBHaFindLinearFitReferenceImage(RGB_id)
{
      if (this.linear_fit_rerefence_id != null) {
            return this.linear_fit_rerefence_id;
      } else {
            var id = this.extractRGBchannel(RGB_id, 'R');
            this.global.temporary_windows[this.global.temporary_windows.length] = id;
      }     return id;
}

RGBHaPrepareHa(rgb_is_linear, testmode)
{
      var nb_channel_id = this.H_id;
      if (nb_channel_id == null) {
            this.util.throwFatalError("Could not find Ha image for mapping to R");
      }
      console.writeln("RGBHaPrepareHa, Ha image " + nb_channel_id);

      /* Make a copy of narrowband image so we do not change the original image.
       */
      console.writeln("RGBHaPrepareHa, copy to map images");
      var mapimages = [ nb_channel_id ];
      this.copyToMapImages(mapimages);
      nb_channel_id = mapimages[0];
      this.util.add_test_image(nb_channel_id, "nb_channel_id_init", testmode);

      /* Optionally crop narrowband image.
       * Normally this should be already done.
       */
      if (this.par.crop_to_common_area.val) {
            console.writeln("RGBHaPrepareHa, crop image " + nb_channel_id);
            this.cropImageIf(nb_channel_id);
      }

      /* Optionally smoothen background. In extreme cases coulod be useful for example when using ABE.
       */
      if (this.par.RGBHa_smoothen_background.val) {
            console.writeln("RGBHaPrepareHa, smoothen background on " + nb_channel_id);
            this.smoothBackgroundBeforeGC(this.util.findWindow(nb_channel_id), this.par.RGBHa_smoothen_background_value.val, rgb_is_linear);
            this.util.add_test_image(nb_channel_id, "nb_channel_id_crop", testmode);
      }

      /* Optionally remove gradients.
       */
      if (this.par.RGBHa_gradient_correction.val) {
            if (!this.par.GC_on_lights.val) {
                  console.writeln("RGBHaPrepareHa, gradient correction on " + nb_channel_id);
                  nb_channel_id = this.runGradientCorrection(this.util.findWindow(nb_channel_id), true);
                  this.util.add_test_image(nb_channel_id, "nb_channel_id_gc", testmode);
            } else {
                  // We have already done gradient correction on lights
                  console.writeln("RGBHaPrepareHa, gradient correction on " + nb_channel_id + " skipped because GC_on_lights is enabled");
            }
      }

      /* If RGB is stretched (non-linear) then stretch also narrowband image.
       * Normally we should use linear images here.
       */
      if (!rgb_is_linear) {
            console.writeln("RGBHaPrepareHa, runHistogramTransform on " + nb_channel_id);
            var win = this.runHistogramTransform(this.util.findWindow(nb_channel_id), false, 'RGB');
            nb_channel_id = win.mainView.id;
            this.util.add_test_image(nb_channel_id, "nb_channel_id_stretched", testmode);
      }     

      return nb_channel_id;
}

RGBHa_max_Ha(RGB_id, nb_channel_id)
{
      var testmode = this.par.debug.val;

      this.util.addProcessingStepAndStatusInfo("RGBHa max(Ha, R) channel on image " + RGB_id + " using using boost factor " + this.par.RGBHa_Combine_BoostFactor.val);

      this.flowchart.flowchartParentBegin("RGBHa_max_Ha");
      this.flowchart.flowchartChildBegin("RGBHa max");

      console.writeln("RGBHa_max_Ha, create boosted Ha");
      var H_boost = this.runPixelMathSingleMapping(
                        nb_channel_id,
                        "RGBHa:H boost",
                        nb_channel_id + " * " + this.par.RGBHa_Combine_BoostFactor.val);
      H_boost = this.util.windowRename(H_boost, nb_channel_id + "_boosted");
      this.util.findWindow(H_boost).show();
      this.util.add_test_image(H_boost, "RGBHa_max_Ha_boosted", testmode);

      // This formula is from VisibleDark YouTube channel
      console.writeln("RGBHa_max_Ha, runPixelMathRGBMapping");
      this.runPixelMathRGBMapping(
            null, 
            this.util.findWindow(RGB_id), 
            "max($T[0], " + H_boost + ")",
            "$T[1]", 
            "iif($T[0]<"+ H_boost + ",$T[2]+0.05*" + H_boost + ",$T[2])");

      this.util.closeOneWindowById(nb_channel_id);
      this.util.closeOneWindowById(H_boost);

      this.flowchart.flowchartChildEnd("RGBHa max");
      this.flowchart.flowchartParentEnd("RGBHa_max_Ha");
}

RGBHa_screen_Ha(RGB_id, nb_channel_id)
{
      var testmode = this.par.debug.val;

      this.util.addProcessingStepAndStatusInfo("RGBHa screen(Ha, R) channel on image " + RGB_id + " using using boost factor " + this.par.RGBHa_Combine_BoostFactor.val);

      this.flowchart.flowchartParentBegin("RGBHa_screen_Ha");
      this.flowchart.flowchartChildBegin("RGBHa max");

      console.writeln("RGBHa_screen_Ha, create boosted Ha");
      var H_boost = this.runPixelMathSingleMapping(
                        nb_channel_id,
                        "RGBHa:H boost",
                        nb_channel_id + " * " + this.par.RGBHa_Combine_BoostFactor.val);
      H_boost = this.util.windowRename(H_boost, nb_channel_id + "_boosted");
      this.util.findWindow(H_boost).show();
      this.util.add_test_image(H_boost, "RGBHa_screen_Ha_boosted", testmode);

      // This formula is from VisibleDark YouTube channel
      console.writeln("RGBHa_screen_Ha, runPixelMathRGBMapping");
      this.runPixelMathRGBMapping(
            null, 
            this.util.findWindow(RGB_id), 
            "combine($T[0], " + H_boost + ", op_screen())",
            "$T[1]", 
            "iif($T[0]<"+ H_boost + ",$T[2]+0.05*" + H_boost + ",$T[2])");

      this.util.closeOneWindowById(nb_channel_id);
      this.util.closeOneWindowById(H_boost);

      this.flowchart.flowchartChildEnd("RGBHa max");
      this.flowchart.flowchartParentEnd("RGBHa_screen_Ha");
}

create_HRR(nb_channel_id, rgb_channel_id)
{
      var P = new ChannelCombination;
      P.colorSpace = ChannelCombination.RGB;
      P.channels = [ // enabled, id
            [true, nb_channel_id],
            [true, rgb_channel_id],
            [true, rgb_channel_id]
      ];

      P.executeGlobal();
      this.printAndSaveProcessValues(P, "HRR");
      
      return ImageWindow.activeWindow;
}

create_continuum_subtracted_image(hrr_win)
{
      /* Median of the continuum channel is calculated here and used as a value in the
       * expression. Using med($T[1]) in the expression does not always give the median
       * of the current image data. Median is calculated from the image data and not
       * from the view properties which may have a cached value from an earlier state
       * of the image.
       */
      var image = hrr_win.mainView.image;
      image.resetSelections();
      image.selectedChannel = 1;
      var median = image.median();
      image.resetSelections();
      var amount = this.par.RGBHa_continuum_amount.val;
      console.writeln("create_continuum_subtracted_image, continuum channel median " + median + ", amount " + amount);

      var P = new PixelMath;
      P.expression = "$T[0] - " + amount + " * ($T[1] - " + median.toFixed(10) + ")";
      P.expression1 = "";
      P.expression2 = "";
      P.expression3 = "";
      P.useSingleExpression = true;
      P.symbols = "";
      P.clearImageCacheAndExit = false;
      P.cacheGeneratedImages = false;
      P.generateOutput = true;
      P.singleThreaded = false;
      P.optimization = true;
      P.use64BitWorkingImage = false;
      P.rescale = false;
      P.rescaleLower = 0;
      P.rescaleUpper = 1;
      P.truncate = true;
      P.truncateLower = 0;
      P.truncateUpper = 1;
      P.createNewImage = false;
      P.showNewImage = true;
      P.newImageId = "";
      P.newImageWidth = 0;
      P.newImageHeight = 0;
      P.newImageAlpha = false;
      P.newImageColorSpace = PixelMath.Gray;
      P.newImageSampleFormat = PixelMath.SameAsTarget;

      P.executeOn(hrr_win.mainView);
      this.printAndSaveProcessValues(P, "continuum_subtracted", hrr_win.mainView.id);
}

normalize_image(imgWin)
{
      /* Median is calculated here and used as a value in the expression. Using med($T)
       * in the expression does not always give the median of the current image data.
       * Median is calculated from the image data and not from the view properties
       * which may have a cached value from an earlier state of the image.
       */
      var image = imgWin.mainView.image;
      image.resetSelections();
      var median = image.median();
      console.writeln("normalize_image, median " + median);

      var P = new PixelMath;
      P.expression = "($T - " + median.toFixed(10) + ") / " + (1 - median).toFixed(10);
      P.expression1 = "";
      P.expression2 = "";
      P.expression3 = "";
      P.useSingleExpression = true;
      P.symbols = "";
      P.clearImageCacheAndExit = false;
      P.cacheGeneratedImages = false;
      P.generateOutput = true;
      P.singleThreaded = false;
      P.optimization = true;
      P.use64BitWorkingImage = false;
      P.rescale = false;
      P.rescaleLower = 0;
      P.rescaleUpper = 1;
      P.truncate = true;
      P.truncateLower = 0;
      P.truncateUpper = 1;
      P.createNewImage = false;
      P.showNewImage = true;
      P.newImageId = "";
      P.newImageWidth = 0;
      P.newImageHeight = 0;
      P.newImageAlpha = false;
      P.newImageColorSpace = PixelMath.SameAsTarget;
      P.newImageSampleFormat = PixelMath.SameAsTarget;

      P.executeOn(imgWin.mainView);
      this.printAndSaveProcessValues(P, "normalize", imgWin.mainView.id);
}

convert_to_grayscale(imgWin)
{
      var P = new ConvertToGrayscale;

      P.executeOn(imgWin.mainView);
      this.printAndSaveProcessValues(P, "", imgWin.mainView.id);
}

boost_Ha(imgWin, boost_factor)
{
      var P = new ExponentialTransformation;
      P.functionType = ExponentialTransformation.PIP;
      P.order = boost_factor;
      P.sigma = 0.00;
      P.useLightnessMask = true;

      P.executeOn(imgWin.mainView);
      this.printAndSaveProcessValues(P, "boostHA", imgWin.mainView.id);
}

HRR_stretch(imgWin, targetBackground)
{
      this.runAutoSTFex(
            imgWin, 
            false,                  // iscolor
            targetBackground, 
            false,                  // silent
            true,                   // rgbLinked
            false,                  // save_process
            this.par.STF_shadowsClipping.val
      );
}

// Continuum Subtract for linear images
// Sort of support non-linear too bvut I guess result are no good
// For the meyhod is describe in website https://www.nightphotons.com/guides/advanced-narrowband-combination
// Some help and ideas also from ContinuumSubtraction.js script by Franklin Marek
RGBHa_ContinuumSubtract(nb_channel_id, rgb_channel_id, rgb_is_linear, testmode)
{
      var nb_channel_win = this.util.findWindow(nb_channel_id);
      var rgb_channel_win = this.util.findWindow(rgb_channel_id);
      var nb_channel_nonlinear = this.util.getKeywordValue(nb_channel_win, "AutoIntegrateNonLinear");
      var rgb_channel_nonlinear = this.util.getKeywordValue(rgb_channel_win, "AutoIntegrateNonLinear");

      if (rgb_is_linear && nb_channel_nonlinear != null) {
            console.writeln("RGBHa_ContinuumSubtract, rgb_channel_nonlinear is " + rgb_channel_nonlinear + ", nb_channel_nonlinear is " + nb_channel_nonlinear);
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_ContinuumSubtract, Ha channel image is not linear but RGB image is linear");
      }
      if (rgb_is_linear && rgb_channel_nonlinear != null) {
            console.writeln("RGBHa_ContinuumSubtract, rgb_channel_nonlinear is " + rgb_channel_nonlinear + ", nb_channel_nonlinear is " + nb_channel_nonlinear);
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_ContinuumSubtract, RGB channel image is not linear but RGB image is linear");
      }
      if ((nb_channel_nonlinear == null) != (rgb_channel_nonlinear == null)) {
            console.writeln("RGBHa_ContinuumSubtract, rgb_channel_nonlinear is " + rgb_channel_nonlinear + ", nb_channel_nonlinear is " + nb_channel_nonlinear);
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_ContinuumSubtract, Ha and RGB images are not in the same state");
      }

      /* Check for smoothing for RGB channel.
       * It is already checked for Ha channel.
       */
      if (this.par.RGBHa_smoothen_background.val) {
            if (this.par.smoothbackground.val == 0) {
                  console.writeln("RGBHa_ContinuumSubtract, smoothen background on " + rgb_channel_id);
                  this.smoothBackgroundBeforeGC(this.util.findWindow(rgb_channel_id), this.par.RGBHa_smoothen_background_value.val, rgb_is_linear);
            } else {
                  console.writeln("RGBHa_ContinuumSubtract, smoothen background on " + rgb_channel_id + " skipped because smoothbackground is " + this.par.smoothbackground.val);
            }
      }

      /* Check for gradient correction  for RGB channel.
       * It is already checked for Ha channel.
       */
      if (this.par.RGBHa_gradient_correction.val) {
            if (!this.par.GC_on_lights.val) {
                  console.writeln("RGBHa_ContinuumSubtract, gradient correction on " + rgb_channel_id);
                  rgb_channel_id = this.runGradientCorrection(rgb_channel_win, true);
                  this.util.add_test_image(rgb_channel_id, "rgb_channel_id_gc", testmode);
            } else {
                  // We have already done gradient correction on lights
                  console.writeln("RGBHa_ContinuumSubtract, gradient correction on " + rgb_channel_id + " skipped because GC_on_lights is enabled");
            }
      }

      /* Create HRR.
       */
      console.writeln("RGBHa_ContinuumSubtract, create HRR");
      var hrr_win = this.create_HRR(nb_channel_id, rgb_channel_id);

      var hrr_id = this.ppar.win_prefix + "Integration_HRR";
      hrr_win.mainView.id = hrr_id;
      if (!rgb_is_linear) {
            this.util.setFITSKeyword(hrr_win, "AutoIntegrateNonLinear", rgb_channel_nonlinear, "");
      }
      this.util.add_test_image(hrr_id, "Integration_HRR_uncalibrated", testmode);

      /* Do BackgroundNeutralization.
       */
      console.writeln("RGBHa_ContinuumSubtract, HRR, background neutralization on " + hrr_id);
      var roi = this.runBackgroundNeutralization(hrr_win);
      this.util.add_test_image(hrr_id, "Integration_HRR_bn", testmode);

      /* Do color calibration. Structure detection uses stars as the white reference.
       * Stars are continuum sources, so Ha emission does not bias the R channel scaling.
       */
      console.writeln("RGBHa_ContinuumSubtract, HRR, color calibration on " + hrr_id);
      this.runColorCalibrationProcess(hrr_win, roi, true);
      this.util.add_test_image(hrr_id, "Integration_HRR_cc", testmode);

      /* Now we have calibrated HRR image.
       */
      this.util.add_test_image(hrr_id, "Integration_HRR_calibrated", testmode);

      /* Optionally remove stars.
       */
      if (this.par.RGBHa_remove_stars.val && !this.RGBHa_H_enhanced_info.starless) {
            if (!this.isStarRemovalToolSelected()) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError(this.RGBHaNoStarRemovalError());
            }
            console.writeln("RGBHa_ContinuumSubtract, remove stars on " + hrr_id);
            this.removeStars(hrr_win, true, false, null, null, false);
            this.util.add_test_image(hrr_id, "Integration_HRR_starless", testmode);
            this.RGBHa_H_enhanced_info.starless = true;
      }

      /* Do continuum subtraction.
       */
      var node = this.flowchart.flowchartOperation("Pixelmath:RGBHa, HRR continuum subtract");
      console.writeln("RGBHa_ContinuumSubtract, continuum subtraction using PixelMath");
      var enhanced_channel_id = this.ppar.win_prefix + "Integration_H_NB_enhanced";

      this.create_continuum_subtracted_image(hrr_win);

      /* Convert to grayscale.
       */
      console.writeln("RGBHa_ContinuumSubtract, convert enhanced H image to grayscale" + enhanced_channel_id);
      this.convert_to_grayscale(hrr_win);

      var enhanced_channel_win = hrr_win;
      enhanced_channel_win.mainView.id = enhanced_channel_id;

      this.util.add_test_image(enhanced_channel_id, "Integration_H_NB_enhanced_linear", testmode);

      if (this.par.RGBHa_combine_time.val != 'SPCC linear') {
            /* Stretch image to make it non-linear.
             */
            if (rgb_is_linear) {
                  // Stretch image to make it non-linear
                  console.writeln("RGBHa_ContinuumSubtract, linked AutoSTF on " + enhanced_channel_id);
                  this.HRR_stretch(enhanced_channel_win, this.par.STF_targetBackground.val);
                  rgb_channel_nonlinear = "Auto STF";
                  rgb_is_linear = false;
                  this.util.setFITSKeyword(enhanced_channel_win, "AutoIntegrateNonLinear", rgb_channel_nonlinear, "");
                  this.util.add_test_image(enhanced_channel_id, "Integration_H_NB_enhanced_nonlinear", testmode);
            }

            /* Normalize image.
             */
            console.writeln("RGBHa_ContinuumSubtract, normalize image using PixelMath");
            this.normalize_image(enhanced_channel_win);

            this.util.add_test_image(enhanced_channel_id, "Integration_H_NB_enhanced_normalized", testmode);

            /* Optionally do noise reduction.
             */
            if (this.par.RGBHa_noise_reduction.val) {
                  console.writeln("RGBHa_ContinuumSubtract, remove noise");
                  this.runNoiseReduction(enhanced_channel_win, null, rgb_is_linear);
                  this.util.add_test_image(nb_channel_id, "Integration_H_NB_enhanced_denoise", testmode);
            }

            /* Optionally boost image.
             */
            if (this.par.RGBHa_boost.val > 0) {
                  console.writeln("RGBHa_ContinuumSubtract, boost image using value " + this.par.RGBHa_boost.val);
                  this.boost_Ha(enhanced_channel_win, this.par.RGBHa_boost.val);

                  this.util.add_test_image(enhanced_channel_id, "Integration_H_NB_enhanced_boostHa", testmode);
            }
      }

      this.engine_end_process(node);

      console.writeln("RGBHa_ContinuumSubtract, enhanced H image " + enhanced_channel_id);

      return enhanced_channel_id;
}

// Create Ha image in linear stage
// Subtract R channel from Ha
RGBHa_init(RGB_id, rgb_is_linear, testmode)
{
      if (this.par.debug.val) {
            testmode = true;
      }

      this.RGB_win = this.util.findWindow(RGB_id);
      var RGB_nonlinear = this.util.getKeywordValue(this.RGB_win, "AutoIntegrateNonLinear");

      if (rgb_is_linear && RGB_nonlinear != null) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_init, no AutoIntegrateNonLinear keyword found for RGB image");
      }

      this.RGBHa_H_enhanced_info.starless = false;
      this.RGBHa_H_enhanced_info.mapping_done = false;

      this.util.addProcessingStepAndStatusInfo("Run Ha mapping init using " + this.local_RGBHa_prepare_method);

      if (this.par.RGBHa_combine_time.val == 'SPCC linear') {
            if (!rgb_is_linear) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("RGBHa_combine_time is SPCC linear but RGB image is not linear");
            }
            if (!this.par.use_spcc.val) {
                  this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                  this.util.throwFatalError("RGBHa_combine_time is SPCC linear but SPCC is not enabled");
            }
      }

      var node = null;
      this.flowchart.flowchartParentBegin("RGBHa init");
      this.flowchart.flowchartChildBegin("RGBHa prepare H");

      console.writeln("RGBHa_init, prepare Ha");
      var nb_channel_id = this.RGBHaPrepareHa(rgb_is_linear, testmode);

      console.writeln("RGBHa_init, " + this.local_RGBHa_prepare_method);

      switch (this.local_RGBHa_prepare_method) {
            case 'Continuum Subtract':
                  if (this.RGB_win.mainView.image.isColor) {
                        console.writeln("RGBHa_init, extract R channel from " + RGB_id);
                        var rgb_channel_id = this.extractRGBchannel(RGB_id, 'R');
                  } else {
                        console.writeln("RGBHa_init, use channel image " + RGB_id);
                        var rgb_channel_id = this.util.copyWindow(this.util.findWindow("Integration_R"), this.util.ensure_win_prefix("Integration_R_RGBHa")).mainView.id;
                  }
                  this.global.temporary_windows[this.global.temporary_windows.length] = rgb_channel_id;
                  this.util.add_test_image(rgb_channel_id, "rgb_channel_id_init", testmode);
            
                  var enhanced_channel_id = this.RGBHa_ContinuumSubtract(nb_channel_id, rgb_channel_id, rgb_is_linear, testmode);

                  var enhanced_channel_win = this.util.findWindow(enhanced_channel_id);

                  this.util.closeOneWindowById(nb_channel_id);
                  this.util.closeOneWindowById(rgb_channel_id);
                  break;

            default:
                  if (this.par.RGBHa_remove_stars.val && !this.RGBHa_H_enhanced_info.starless) {
                        if (!this.isStarRemovalToolSelected()) {
                              this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
                              this.util.throwFatalError(this.RGBHaNoStarRemovalError());
                        }
                        console.writeln("RGBHa_init, remove stars on " + nb_channel_id);
                        this.removeStars(this.util.findWindow(nb_channel_id), true, false, null, null, false);
                        this.util.add_test_image(nb_channel_id, "nb_channel_id_starless", testmode);
                        this.RGBHa_H_enhanced_info.starless = true;
                  }
                  var enhanced_channel_id = nb_channel_id;
                  var enhanced_channel_win = this.util.findWindow(enhanced_channel_id);
                  if (rgb_is_linear && this.par.RGBHa_combine_time.val != 'SPCC linear') {
                        enhanced_channel_win = this.runHistogramTransform(enhanced_channel_win, false, 'H');
                        enhanced_channel_id = enhanced_channel_win.mainView.id;
                  }
                  break;
      }

      console.writeln("RGBHa_init, created enhanced H image " + enhanced_channel_id);

      this.guiUpdatePreviewWin(enhanced_channel_win);
      enhanced_channel_win.show();

      this.iconized_image_ids.push(enhanced_channel_id);

      this.flowchart.flowchartChildEnd("RGBHa prepare H");
      this.flowchart.flowchartParentEnd("RGBHa init");

      this.engine_end_process(node);

      this.RGBHa_H_enhanced_info.nb_channel_id = enhanced_channel_id; // Set Ha for this.RGBHa_mapping

      if (this.par.RGBHa_combine_time.val == 'SPCC linear') {
            console.writeln("RGBHa_init, " + this.par.RGBHa_combine_time.val + ", do RGBHa_mapping");
            this.RGBHa_mapping(RGB_id);
      }
}

// Do the actual mapping using combined non-linear image
// unless 'SPCC linear' is selected
RGBHa_mapping(RGB_id)
{
      if (this.RGBHa_H_enhanced_info.mapping_done) {
            return;
      }
      this.RGBHa_H_enhanced_info.mapping_done = true;

      this.RGB_win = this.util.findWindow(RGB_id);
      var RGB_nonlinear = this.util.getKeywordValue(this.RGB_win, "AutoIntegrateNonLinear");

      var testmode = this.par.debug.val;
      var nb_channel_id = this.RGBHa_H_enhanced_info.nb_channel_id; // Ha

      var nb_channel_win = this.util.findWindow(nb_channel_id);
      var nb_channel_nonlinear = this.util.getKeywordValue(nb_channel_win, "AutoIntegrateNonLinear");

      if ((nb_channel_nonlinear == null) != (RGB_nonlinear == null) && !this.global.get_flowchart_data) {
            console.writeln("nb_channel_nonlinear " + nb_channel_nonlinear + ", RGB_nonlinear " + RGB_nonlinear); 
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_mapping, Ha and RGB images are not in the same linear/non-linear state");
      }
      if (this.par.RGBHa_combine_time.val == 'SPCC linear' && nb_channel_nonlinear != null && !this.global.get_flowchart_data) {
            this.save_images_in_save_id_list(); // Save images so we can retur with AutoContinue
            this.util.throwFatalError("RGBHa_mapping, Ha image is not linear but RGBHa_combine_time is SPCC linear");
      }

      this.util.addProcessingStepAndStatusInfo("Run Ha mapping " + this.local_RGBHa_combine_method + " on R using " + nb_channel_id);
      
      this.flowchart.flowchartParentBegin("RGBHa mapping");
      this.flowchart.flowchartChildBegin("RGBHa combine");

      console.writeln("RGBHa_mapping, " + this.local_RGBHa_combine_method);

      this.util.add_test_image(RGB_id, "rgb_channel_id_before_mapping", testmode);

      switch (this.local_RGBHa_combine_method) {
            case 'Add':
                  console.writeln("RGBHa_mapping, runPixelMathRGBMapping");
                  this.runPixelMathRGBMapping(
                        null, 
                        this.util.findWindow(RGB_id), 
                        "$T * " + (1 - this.par.RGBHa_Add_BoostFactor.val) + " + " + nb_channel_id + " * " + this.par.RGBHa_Add_BoostFactor.val,
                        "$T", 
                        "$T");
                  break;

            case 'Bright structure add':
                  var R = this.par.RGBHa_Combine_BoostFactor.val;
                  var G = 0.0;
                  var B = 0.05 * this.par.RGBHa_Combine_BoostFactor.val;
                  var m = 0.999;

                  // This formula is from Night Photons web site
                  console.writeln("RGBHa_mapping, runPixelMathRGBMapping");
                  this.runPixelMathRGBMapping(
                        null, 
                        this.util.findWindow(RGB_id), 
                        "$T[0] * ~"+ R + " + "+ R + " * mtf(~" + m + ", (mtf(" + m + ", $T[0]) + mtf(" + m + ", " + nb_channel_id + ")))",
                        "$T[1] * ~"+ G + " + "+ G + " * mtf(~" + m + ", (mtf(" + m + ", $T[1]) + mtf(" + m + ", " + nb_channel_id + ")))", 
                        "$T[2] * ~"+ B + " + "+ B + " * mtf(~" + m + ", (mtf(" + m + ", $T[2]) + mtf(" + m + ", " + nb_channel_id + ")))");
                  break;

            case 'Max':
                  console.writeln("RGBHa_mapping, RGBHa_max_Ha");
                  this.RGBHa_max_Ha(RGB_id, nb_channel_id);
                  break;

            case 'Screen':
                  console.writeln("RGBHa_mapping, RGBHa_screen_Ha");
                  this.RGBHa_screen_Ha(RGB_id, nb_channel_id);
                  break;

            case 'Med subtract add':
                  console.writeln("RGBHa_mapping, runPixelMathRGBMapping");
                  this.runPixelMathRGBMapping(
                        null, 
                        this.util.findWindow(RGB_id), 
                        "$T[0] + " + this.par.RGBHa_Combine_BoostFactor.val + " * (" + nb_channel_id + " - Med(" + nb_channel_id + "))",
                        "$T[1]", 
                        "$T[2] + " + (this.par.RGBHa_Combine_BoostFactor.val * 0.2) + " * (" + nb_channel_id + " - Med(" + nb_channel_id + "))");
                  break;

            case 'None':
                  break;

            default:
                  this.util.throwFatalError("Invalid RGBHa method " + this.local_RGBHa_combine_method + " for RGBHa mapping");
      }

      if (this.par.RGBHa_combine_time.val == 'SPCC linear') {
            console.writeln("RGBHa_mapping, " + this.par.RGBHa_combine_time.val + ", do color calibration");
            this.runColorCalibration(this.util.findWindow(RGB_id), 'linear');
      }

      this.setAutoIntegrateFilters(RGB_id, [ RGB_id, nb_channel_id ]);

      this.flowchart.flowchartChildEnd("RGBHa add H");
      this.flowchart.flowchartParentEnd("RGBHa mapping");
}

testRGBHaMapping1(savelog)
{
      if (savelog) {
            this.util.beginLog();
      }

      this.util.addProcessingStep("Test Ha mapping to RGB");

      this.global.is_processing = this.global.processing_state.enhancements_processing;

      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_uncalibrated");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_calibrated");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_background");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced");
      this.util.closeOneWindowById(this.ppar.win_prefix + "RGBHa_ContinuumSubtractTemp");
      this.util.closeOneWindowById(this.ppar.win_prefix + "IntegratiIntegration_HRR_starlessT_medT");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_linear");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_nonlinear");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_normalized");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_normalized_1st");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_boostHa");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_enhanced_denoise");
      this.util.closeOneWindowById(this.ppar.win_prefix + "RGBHa_RGB_mapped");
      this.util.closeOneWindowById(this.ppar.win_prefix + "RGBHa_RGB_original_HT");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_NB_med");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_R_NB_med");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_R_RGBHa");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_prepared");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_starless");
      this.util.closeOneWindowById(this.ppar.win_prefix + "rgb_channel_id_gc");
      this.util.closeOneWindowById(this.ppar.win_prefix + "rgb_channel_id_stretched");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_init");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_crop");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_linearfit");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_gc");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_denoise");
      this.util.closeOneWindowById(this.ppar.win_prefix + "nb_channel_id_stretched");
      this.util.closeOneWindowById(this.ppar.win_prefix + "rgb_channel_id_init");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_bn");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_cc");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_HRR_stretched");
      this.util.closeOneWindowById(this.ppar.win_prefix + "RGBHa_max_Ha_boosted");
      this.util.closeOneWindowById(this.ppar.win_prefix + "RGBHa_screen_Ha_boosted");
      this.util.closeOneWindowById(this.ppar.win_prefix + "rgb_channel_id_gc");
      this.util.closeOneWindowById(this.ppar.win_prefix + "H_to_R_boost");
      this.util.closeOneWindowById(this.ppar.win_prefix + "H_to_B_boost");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_H_map");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_R_map");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_G_map");
      this.util.closeOneWindowById(this.ppar.win_prefix + "Integration_B_map");
      
      this.flowchart.flowchartReset();
      this.flowchart.flowchartInit();

      this.findIntegratedChannelAndRGBImages(false);

      if (this.par.RGBHa_test_value.val == 'Continuum') {
            this.RGBHa_ContinuumSubtract(this.H_id, this.R_id, true, true);

      } else {
            if (this.par.use_spcc.val) {
                  this.initSPCCvalues();
            }
      
            if (this.par.crop_to_common_area.val) {
                  this.findCropInformationAutoContinue();
            }
            var color_win = this.util.findWindow(this.ppar.win_prefix + "RGBHa_RGB_original");

            if (this.R_id != null && this.G_id != null && this.B_id != null) {
                  var images = [this.R_id, this.G_id, this.B_id];
                  console.writeln("testRGBHaMapping, create _map images");
                  this.copyToMapImages(images);
                  if (this.par.crop_to_common_area.val) {
                        for (var i = 0; i < images.length; i++) {
                              this.cropImageIf(images[i]);
                        }
                  }
                  this.linear_fit_rerefence_id = images[0];
            }
            if (color_win == null) {
                  if (this.RGB_color_id == null) {
                        // Try to create color image from channel images
                        console.writeln("testRGBHaMapping, create color image from channel images");
                        if (this.R_id != null && this.G_id != null && this.B_id != null) {
                              console.writeln("testRGBHaMapping, create RGB image from " + images);
                              this.linearFitArray(this.linear_fit_rerefence_id, images);
                              if (this.par.use_GC_on_L_RGB.val) {
                                    for (var i = 0; i < images.length; i++) {
                                          if (this.par.smoothbackground.val > 0) {
                                                this.smoothBackgroundBeforeGC(this.util.findWindow(images[i]), this.par.smoothbackground.val, true);
                                          }
                                          images[i] = this.runGradientCorrection(this.util.findWindow(images[i]), true);
                                    }
                              }
                              color_win = this.combineRGBimageEx(this.ppar.win_prefix + "RGBHa_RGB_original", images);
                              color_win.show();
                              if (this.par.use_background_neutralization.val) {
                                    this.runBackgroundNeutralization(color_win);
                              }
                              if (this.par.use_spcc.val) {
                                    this.solveImageForColorCalibration(color_win.mainView.id);
                              }
                              this.runColorCalibration(color_win, 'linear');
                        } else {
                              this.util.throwFatalError("Could not find or create RGB image");
                        }
                  } else {
                        console.writeln("testRGBHaMapping, use existing color image " + this.RGB_color_id);
                        color_win = this.util.copyWindow(this.util.findWindow(this.RGB_color_id), this.ppar.win_prefix + "RGBHa_RGB_original");
                  }
            }

            this.checkWinFilePathForOutputDir(color_win);

            var color_win_HT = this.util.copyWindow(color_win, this.ppar.win_prefix + "RGBHa_RGB_original_HT");
            console.writeln("testRGBHaMapping, stretch image " + color_win_HT.mainView.id);
            color_win_HT = this.runHistogramTransform(color_win_HT, true, 'RGB');

            var test_win = this.util.copyWindow(color_win, this.ppar.win_prefix + "RGBHa_RGB_mapped");

            this.RGBHa_init(test_win.mainView.id, true, true);

            test_win = this.runHistogramTransform(test_win, true, 'RGB');
            
            this.RGBHa_mapping(test_win.mainView.id);

            if (images != null) {
                  // Channel images, not used with color/OSC files
                  this.util.closeWindowsFromArray(images);
            }
      }

      this.util.addProcessingStep("Ha mapping to RGB processing completed");
      if (savelog) {
            this.writeProcessingStepsAndEndLog(null, true, this.ppar.win_prefix + "AutoRGBHa");
      }

      for (var i = 0; i < this.iconized_image_ids.length; i++) {
            this.util.windowIconizeAndKeywordif(this.iconized_image_ids[i]);
      }
      for (var i = 0; i < this.global.test_image_ids.length; i++) {
            this.util.windowIconizeAndKeywordif(this.global.test_image_ids[i]);
      }
      
      this.flowchart.flowchartDone();

      this.global.is_processing = this.global.processing_state.none;

      console.noteln("Testing completed");
}

testRGBHaMapping()
{
      if (this.par.RGBHa_test_value.val == 'All mappings') {
            this.util.beginLog();
            for (var i = 0; i < this.gui.RGBHa_prepare_method_values.length; i++) {
                  this.local_RGBHa_prepare_method = this.gui.RGBHa_prepare_method_values[i];
                  for (var j = 0; j < this.gui.RGBHa_combine_method_values.length; j++) {
                        this.local_RGBHa_combine_method = this.gui.RGBHa_combine_method_values[j];
                        console.noteln("Testing RGBHa mapping with prepare method " + this.local_RGBHa_prepare_method + " and combine method " + this.local_RGBHa_combine_method);
                        // Run test
                        this.testRGBHaMapping1(false);
                        // Rename final result based on methods
                        var test_win = this.util.findWindow(this.ppar.win_prefix + "RGBHa_RGB_mapped");
                        test_win.mainView.id = this.ppar.win_prefix + "RGBHa_RGB_mapped_" + this.util.mapBadWindowNameChars(this.local_RGBHa_prepare_method) + "_" + this.util.mapBadWindowNameChars(this.local_RGBHa_combine_method);
                        this.checkCancel();
                  }
            }
            this.writeProcessingStepsAndEndLog(null, true, this.ppar.win_prefix + "AutoRGBHa_AllMappings");
      } else {
            this.testRGBHaMapping1(true);
      }
}

// This is called when we have this.local_RGB_stars set to true.
// It creates this.RGB_stars_win_HT (assigned by the caller) and returns it.
createRGBstars()
{
      if (this.R_id == null || this.G_id == null || this.B_id == null) {
            this.util.throwFatalError("RGB stars option is selected but no R, G, B images found.");
      }

      console.writeln("RGB stars, combine RGB stars from " + this.R_id + ", " + this.G_id + ", " + this.B_id);

      // Make copies of original images
      console.writeln("RGB stars, force copy of channel images");
      let channel_wins = [ this.util.forceCopyWindow(this.util.findWindow(this.R_id), this.util.ensure_win_prefix(this.R_id + "_for_stars")),
                           this.util.forceCopyWindow(this.util.findWindow(this.G_id), this.util.ensure_win_prefix(this.G_id + "_for_stars")),
                           this.util.forceCopyWindow(this.util.findWindow(this.B_id), this.util.ensure_win_prefix(this.B_id + "_for_stars")) ];
      this.flowchart.flowchartParentBegin("Channels");
      for (let i = 0; i < channel_wins.length; i++) {
            if (channel_wins[i] == null) {
                  this.util.throwFatalError("Could not find channel image " + [this.R_id, this.G_id, this.B_id][i] + " for RGB stars creation.");
            }
            this.flowchart.flowchartChildBegin(this.findChannelFromName(channel_wins[i].mainView.id));

            this.cropImageIf(channel_wins[i].mainView.id, true);
            
            this.flowchart.flowchartChildEnd(this.findChannelFromName(channel_wins[i].mainView.id));
      }
      this.flowchart.flowchartParentEnd("Channels");

      console.writeln("RGB stars, linear fit");
      this.linearFitArray(channel_wins[0].mainView.id, [ channel_wins[1].mainView.id, channel_wins[2].mainView.id ], true);

      // Combine RGB image
      console.writeln("RGB stars, combine RGB image from channel images");
      let win = this.combineRGBStars([ channel_wins[0].mainView.id, channel_wins[1].mainView.id, channel_wins[2].mainView.id ]);
      let tmp_id = this.ppar.win_prefix + "Integration_RGB_stars_tmp";
      this.util.closeOneWindowById(tmp_id);
      win.mainView.id = tmp_id;

      var stars_auto_spcc = this.startAutoSPCCForRGBStars();
      if (this.par.use_spcc.val) {
            // SPCC needs a solved image. Solution is reused for the RGB image.
            this.solveImageForColorCalibration(win.mainView.id);
      }
      console.writeln("RGB stars, color calibration on RGB stars image " + win.mainView.id);
      this.runColorCalibration(win, 'linear', true);
      if (stars_auto_spcc) {
            this.endAutoSPCCForRGBStars();
      }

      console.writeln("RGB stars, saturation on RGB stars image " + win.mainView.id);
      this.runCurvesTransformationSaturation(win, null);

      if (this.par.skip_sharpening.val) {
            console.writeln("RGB stars, no sharpening on RGB stars image " + win.mainView.id);
      } else if (this.par.use_blurxterminator.val) {
            console.writeln("RGB stars, run BlurXTerminator on RGB stars image " + win.mainView.id);
            this.runBlurXTerminator(win, false);
      }

      console.writeln("RGB stars, run noise reduction on RGB stars image " + win.mainView.id);
      this.runNoiseReduction(win, null, true);

      // Save a copy of the RGB image before streching
      let win2 = this.util.forceCopyWindow(win, this.util.ensure_win_prefix("Integration_RGB_for_stars"));
      this.iconized_image_ids.push(win2.mainView.id);

      // Run HistogramTransform to stretch image to non-linear
      console.writeln("RGB stars, stretching on RGB stars image " + win.mainView.id);
      this.runHistogramTransform(win, true, 'stars');

      // Save a copy of the RGB image before we remove stars
      win2 = this.util.forceCopyWindow(win, this.util.ensure_win_prefix("Integration_RGB_for_stars_HT"));
      this.iconized_image_ids.push(win2.mainView.id);

      // Remove stars and get the stars image
      console.writeln("RGB stars, remove stars from image " + win.mainView.id);
      // Image is already stretched so it is not linear any more
      let stars_win_HT = this.removeStars(win, false, true, null, null, this.par.unscreen_stars.val);
      if (stars_win_HT == null) {
            this.util.throwFatalError("Could not create RGB stars image, removeStars failed.");
      }
      this.util.windowRename(stars_win_HT.mainView.id, this.ppar.win_prefix + "Integration_RGB_stars");
      console.writeln("Created RGB stars image " + stars_win_HT.mainView.id);

      // Close temporary channel windows
      for (let i = 0; i < channel_wins.length; i++) {
            this.util.closeOneWindow(channel_wins[i]);
      }
      this.util.closeOneWindow(win);

      console.noteln("RGB stars, completed, created image " + stars_win_HT.mainView.id);

      return stars_win_HT;
}

/* Process RGB image
 *
 * optionally run background neutralization on RGB image
 * by default run color calibration on RGB image
 * optionally run GC on RGB image
 * by default run noise reduction on RGB image using a mask
 * run histogram transformation on RGB image to make in non-linear
 * optionally increase saturation
 */
processRGBimage(RGBmapping)
{
      this.util.addProcessingStepAndStatusInfo("Process RGB image, RGB stretched is " + RGBmapping.stretched);

      var RGB_processed_HT_id;

      if (this.preprocessed_images == this.global.start_images.L_RGB_HT ||
            this.preprocessed_images == this.global.start_images.RGB_HT) 
      {
            /* We already have run HistogramTransformation. */
            this.util.addProcessingStep("Start from image " + this.RGB_HT_start_win.mainView.id);
            let win = this.util.copyWindow(this.RGB_HT_start_win, this.ppar.win_prefix + "Integration_RGB_HT");
            RGB_processed_HT_id = win.mainView.id;
            if (this.preprocessed_images == this.global.start_images.RGB_HT) {
                  this.colorEnsureMask(RGB_processed_HT_id, true, false);
            }
            RGBmapping.stretched = true;

            /* Image is non-linear, check for noise reduction. */
            if (this.checkNoiseReduction(this.is_color_files ? 'color' : 'RGB', 'nonlinear')) {
                  this.runNoiseReduction(ImageWindow.windowById(RGB_processed_HT_id), this.mask_win, false);
            }
      } else {
            var gc_done;
            // SPCC selection before image solving and color calibration. Auto selected SPCC
            // may fall back to ColorCalibration but background neutralization is still run
            // in the same place as with SPCC so processing order matches the flowchart.
            var spcc_selected = this.par.use_spcc.val;
            if (this.preprocessed_images == this.global.start_images.RGB_GC) {
                  /* We have gradient corrected integrated image. */
                  this.util.addProcessingStep("Start from image " + this.RGB_GC_start_win.mainView.id);
                  let win = this.util.copyWindow(this.RGB_GC_start_win, this.ppar.win_prefix + "Integration_RGB_processed");
                  this.RGB_processed_id = win.mainView.id;
                  if (this.par.solve_image.val || this.par.use_spcc.val) {
                        this.solveImageForColorCalibration(this.RGB_processed_id);
                  }
                  gc_done = false;
            } else {
                  if (this.preprocessed_images == this.global.start_images.RGB) {
                        // start from combined RGB image
                        this.util.addProcessingStep("Start from image " + this.RGB_color_id);
                        this.mapColorImage(this.RGB_color_id, this.ppar.win_prefix + "Integration_RGB_map");
                  }
                  if (this.checkNoiseReduction(this.is_color_files ? 'color' : 'RGB', 'combined')) {
                        this.runNoiseReduction(this.RGB_win, this.mask_win, !RGBmapping.stretched);
                  }
                  if (this.par.bxt_correct_only_before_cc.val && this.par.use_blurxterminator.val) {
                        this.runBlurXTerminator(this.RGB_win, true);
                  }
                  if (this.par.solve_image.val || this.par.use_spcc.val) {
                        this.solveImageForColorCalibration(this.RGB_win.mainView.id);
                  }
                  if (this.par.use_GC_on_L_RGB.val
                      || (this.is_color_files && this.par.GC_before_channel_combination.val && !this.par.use_GC_on_L_RGB_stretched.val)) 
                  {
                        console.writeln("GC RGB");
                        if (this.par.smoothbackground.val > 0) {
                              this.smoothBackgroundBeforeGC(this.RGB_win, this.par.smoothbackground.val, true);
                        }
                        this.RGB_processed_id = this.runGradientCorrection(this.RGB_win, false);
                  } else {
                        console.writeln("No GC for RGB");
                        this.RGB_processed_id = this.noGradientCorrectionCopyWin(this.RGB_win);
                  }
                  gc_done = true;
            }

            if (this.par.use_background_neutralization.val && !spcc_selected) {
                  /* Without SPCC, run background neutralization before CC. */
                  this.runBackgroundNeutralization(ImageWindow.windowById(this.RGB_processed_id));
            }
            if (!gc_done && this.par.bxt_correct_only_before_cc.val && this.par.use_blurxterminator.val) {
                  this.runBlurXTerminator(ImageWindow.windowById(this.RGB_processed_id), true);
            }
            /* Color calibration on RGB
            */
            this.runColorCalibration(ImageWindow.windowById(this.RGB_processed_id), 'linear');
            if (this.par.use_background_neutralization.val && spcc_selected) {
                  /* With SPCC, run background neutralization after CC. */
                  this.runBackgroundNeutralization(ImageWindow.windowById(this.RGB_processed_id));
            }

            if (this.par.use_RGBNB_Mapping.val) {
                  /* Do RGBNB mapping on combined and color calibrated RGB image. */
                  this.RGB_processed_id = this.doRGBNBmapping(this.RGB_processed_id);
            }

            if (this.is_color_files || !this.is_luminance_images) {
                  /* Color or narrowband or RGB. */
                  this.colorEnsureMask(this.RGB_processed_id, RGBmapping.stretched, false);
            }
            if (!RGBmapping.stretched) {
                  if (!this.par.skip_sharpening.val) {
                        if (this.par.use_blurxterminator.val) {
                              this.runBlurXTerminator(ImageWindow.windowById(this.RGB_processed_id), false);
                        }
                  }
                  /* Check noise reduction only after BlurXTerminator. */
                  if (this.checkNoiseReduction(this.is_color_files ? 'color' : 'RGB', 'processed')) {
                        this.runNoiseReduction(ImageWindow.windowById(this.RGB_processed_id), this.mask_win, !RGBmapping.stretched);
                  }
                  if (this.process_narrowband && this.par.narrowband_normalization.val && !this.global.get_flowchart_data) {
                        this.narrowbandNormalizationMatchRGBSky(ImageWindow.windowById(this.RGB_processed_id));
                  }
                  /* Add saturation after noise reduction so we do not increase
                   * the color noise before it is removed.
                   */
                  if (this.process_narrowband && this.par.linear_increase_saturation.val > 0) {
                        /* Default 1 means no increase with narrowband. */
                        var linear_increase_saturation = this.par.linear_increase_saturation.val - 1;
                  } else {
                        var linear_increase_saturation = this.par.linear_increase_saturation.val;
                  }
                  if (linear_increase_saturation > 0) {
                        /* Add saturation linear RGB
                        */
                        console.writeln("Add saturation to linear RGB, " + linear_increase_saturation + " steps");
                        for (var i = 0; i < linear_increase_saturation; i++) {
                              this.increaseSaturation(ImageWindow.windowById(this.RGB_processed_id), this.mask_win);
                        }
                  }
                  if (this.par.use_RGBHa_Mapping.val) {
                        /* Initialize RGBHa mapping using combined and color calibrated linear RGB image. */
                        this.RGBHa_init(this.RGB_processed_id, true, false);
                  }

                  if (this.par.remove_stars_before_stretch.val || this.remove_stars_for_RGB_stars()) {
                        let win = this.removeStars(this.util.findWindow(this.RGB_processed_id), true, !this.local_RGB_stars, null, null, this.par.unscreen_stars.val);
                        if (win != null && !this.local_RGB_stars) {
                              this.RGB_stars_win = win;
                              this.util.windowRename(this.RGB_stars_win.mainView.id, this.ppar.win_prefix + "Integration_RGB_stars");
                        }
                        if (!this.is_luminance_images) {
                              // use starless RGB image as mask
                              this.colorEnsureMask(this.RGB_processed_id, false, true);
                        }
                  }

                  if (this.save_processed_images) {
                        this.saveProcessedImage(this.RGB_processed_id, this.RGB_processed_id);
                  }
                  if (this.par.save_stretched_starless_channel_images.val && this.is_color_files) {
                        this.extractChannelsAndSaveStarlessImages(this.RGB_processed_id);
                  }
            
                  /* On RGB image run HistogramTransform to stretch image to non-linear
                  */
                  RGB_processed_HT_id = this.util.ensure_win_prefix(this.util.replacePostfixOrAppend(this.RGB_processed_id, ["_processed"], "_HT"));
                  this.runHistogramTransform(
                              this.util.copyWindow(
                                    ImageWindow.windowById(this.RGB_processed_id), 
                                    RGB_processed_HT_id), 
                              true,
                              'RGB');
                  RGBmapping.stretched = true;

                  if (this.checkNoiseReduction(this.is_color_files ? 'color' : 'RGB', 'nonlinear')) {
                         this.runNoiseReduction(ImageWindow.windowById(RGB_processed_HT_id), this.mask_win, false);
                  }

                  if (this.par.remove_stars_stretched.val) {
                        let win = this.removeStars(this.util.findWindow(RGB_processed_HT_id), false, true, null, null, this.par.unscreen_stars.val);
                        if (win != null && !this.local_RGB_stars) {
                              this.RGB_stars_win_HT = win;
                        }
                        if (!this.is_luminance_images) {
                              // use starless RGB image as mask
                              this.colorEnsureMask(RGB_processed_HT_id, true, true);
                        }
                  }
            } else {
                  RGB_processed_HT_id = this.RGB_processed_id;

                  if (this.checkNoiseReduction(this.is_color_files ? 'color' : 'RGB', 'nonlinear')) {
                        this.runNoiseReduction(ImageWindow.windowById(RGB_processed_HT_id), this.mask_win, false);
                  }
            }
      }
      if (this.par.use_GC_on_L_RGB_stretched.val) {
            if (this.par.smoothbackground.val > 0) {
                  this.smoothBackgroundBeforeGC(this.util.findWindow(RGB_processed_HT_id), this.par.smoothbackground.val, false);
            }
            this.runGradientCorrection(this.util.findWindow(RGB_processed_HT_id), true);
      }
      /* If we have non-stretched stars image stretch it.
       */
      if (this.RGB_stars_win != null)  {
            let stars_id = this.util.ensure_win_prefix(RGB_processed_HT_id + "_stars");
            this.runHistogramTransform(
                  this.util.copyWindow(this.RGB_stars_win, stars_id), 
                  true,
                  'stars');
            this.RGB_stars_win_HT = this.util.findWindow(stars_id);
      } else if (this.RGB_stars_win_HT != null)  {
            this.RGB_stars_win_HT.mainView.id =  RGB_processed_HT_id + "_stars";
      }

      if (this.process_narrowband && this.par.non_linear_increase_saturation.val > 0) {
            /* Default 1 means no increase with narrowband. */
            var non_linear_increase_saturation = this.par.non_linear_increase_saturation.val - 1;
      } else {
            var non_linear_increase_saturation = this.par.non_linear_increase_saturation.val;
      }
      if (non_linear_increase_saturation > 0) {
            /* Add saturation on RGB
            */
            for (var i = 0; i < non_linear_increase_saturation; i++) {
                  this.increaseSaturation(ImageWindow.windowById(RGB_processed_HT_id), this.mask_win);
            }
      }
      console.writeln("processRGBimage done");
      return RGB_processed_HT_id;
}

// Run PixelMath in place with one expression or with separate R, G and B expressions.
// No logging or flowchart, returns the process.
runPixelMathExpressions(imgWin, expressions)
{
      var P = new PixelMath;

      P.expression = expressions[0];
      if (expressions.length == 1) {
            P.useSingleExpression = true;
      } else {
            P.expression1 = expressions[1];
            P.expression2 = expressions[2];
            P.useSingleExpression = false;
      }
      P.showNewImage = false;
      P.createNewImage = false;
      P.newImageId = "";
      P.newImageColorSpace = PixelMath.RGB;

      imgWin.mainView.beginProcess(UndoFlag.NoSwapFile);
      P.executeOn(imgWin.mainView);
      imgWin.mainView.endProcess();

      return P;
}

smoothBackground(win, val, factor)
{
      var mapping = "iif($T<" + val + "," + val + "-(" + val + "-$T)*" + factor + ",$T)";

      this.runPixelMathSingleMappingEx(win.mainView.id, "smooth background", mapping, false, null);
}

autoContrast(win, contrast_limit_low, contrast_limit_high)
{
      console.writeln("autoContrast: image " + win.mainView.id + ", low limit " + contrast_limit_low + ", high limit " + contrast_limit_high);

      if (this.global.get_flowchart_data) {
            var node = this.flowchart.flowchartOperation("PixelMath:autocontrast");
            return;
      }

      var mapping = this.autoContrastExpression(win, contrast_limit_low, contrast_limit_high);
      console.writeln("autoContrast: mapping " + mapping);

      this.runPixelMathSingleMappingEx(win.mainView.id, "autocontrast", mapping, false, null);
}

// Auto contrast PixelMath expression
autoContrastExpression(win, contrast_limit_low, contrast_limit_high)
{
      var low_adjust = this.getAdjustPoint(win, contrast_limit_low);
      var high_adjust = this.getAdjustPoint(win, contrast_limit_high);

      return "($T-" + low_adjust.normalizedAdjustPoint + ")*(1/(" + high_adjust.normalizedAdjustPoint + "-" + low_adjust.normalizedAdjustPoint + "))";
}

findNarrowBandPalette(name)
{
      for (var i = 0; i < this.global.narrowBandPalettes.length; i++) {
            if (this.global.narrowBandPalettes[i].name == name) {
                  return this.global.narrowBandPalettes[i];
            }
      }
      this.util.throwFatalError("Could not find narrowband palette " + name);
      return null;
}

useStretchedNarrowBandData(name)
{
      for (var i = 0; i < this.global.narrowBandPalettes.length; i++) {
            if (this.global.narrowBandPalettes[i].name == name) {
                  return this.global.narrowBandPalettes[i].stretched;
            }
      }
      return false;
}

// Rename and save palette batch image
narrowbandPaletteBatchFinalImage(palette_name, winId, enhancements)
{
      // rename and save image using palette name
      console.writeln("narrowbandPaletteBatchFinalImage:rename " + winId + " using " + palette_name);
      var palette_image = this.util.mapBadChars(palette_name);
      palette_image = this.ppar.win_prefix + "Auto_" + palette_image;
      if (enhancements) {
            palette_image = palette_image + "_enh";
      }
      palette_image = this.util.windowRenameKeepifEx(winId, palette_image, true, true);
      console.writeln("narrowbandPaletteBatchFinalImage:new name " + palette_image);
      // set final image keyword so it easy to save all file e.g. as 16 bit TIFF
      console.writeln("narrowbandPaletteBatchFinalImage:set final image keyword");
      this.setFinalImageKeyword(ImageWindow.windowById(palette_image));
      // save image
      console.writeln("narrowbandPaletteBatchFinalImage:save image " + palette_image);
      this.saveProcessedWindow(palette_image);
      this.util.addProcessingStep("Narrowband palette batch final image " + palette_image);
      return palette_image;
}

// True if AutoContinue uses integrated H and O images, or extracts them from a color image,
// and there is no S image. Start images are from the last call to autocontinueHasNarrowband.
autocontinueMissingSChannel()
{
      if (this.autocontinueExtractsNarrowband()) {
            return !this.narrowbandExtractionChannels().includes("S");
      }
      if (this.preprocessed_images != this.global.start_images.L_R_G_B || this.H_id == null || this.O_id == null) {
            return false;
      }
      var S_id = this.util.ensure_win_prefix("Integration_S");
      return this.S_id == null &&
             this.findWindowNoPrefixIf(S_id, true) == null &&
             this.findWindowAutoContinuePrefix(S_id, true) == null;
}

// Run through all narrowband palette options
autointegrateNarrowbandPaletteBatch(parent, auto_continue)
{
      console.writeln("autointegrateNarrowbandPaletteBatch");
      if (this.par.use_narrowband_multiple_mappings.val) {
            var current_mappings = this.par.narrowband_multiple_mappings_list.val.split(",");
            for (var i = 0; i < current_mappings.length; i++) {
                  var found = false;
                  for (var j = 0; j < this.global.narrowBandPalettes.length; j++) {
                        if (current_mappings[i].trim() == this.global.narrowBandPalettes[j].name) {
                              found = true;
                              break;
                        }
                  }
                  if (!found) {
                        this.util.throwFatalError("Unknow narrowband mapping " + current_mappings[i].trim());
                  }
            }
      }
      // Palettes that need S channel are skipped in AutoContinue if there is no S image,
      // for example when channels are from dual-band images
      var run_palettes = [];
      var skipped_palettes = [];
      var s_channel_missing = auto_continue && this.autocontinueMissingSChannel();
      for (let palette of this.global.narrowBandPalettes) {
            let selected = this.par.use_narrowband_multiple_mappings.val
                              ? current_mappings.some((name) => name.trim() == palette.name)
                              : palette.all;
            if (selected) {
                  let needs_S = /\bS\b/.test(palette.R + "," + palette.G + "," + palette.B);
                  (s_channel_missing && needs_S ? skipped_palettes : run_palettes).push(palette.name);
            }
      }
      this.batch_warning = null;
      this.autocontinue_error = null;
      if (skipped_palettes.length > 0) {
            var skipped_txt = "Skipped narrowband palettes that need S channel, there is no S image: " + skipped_palettes.join(", ");
            console.warningln(skipped_txt);
            if (run_palettes.length == 0) {
                  this.autocontinue_error = "<p>All selected narrowband palettes need S channel but there is no S image: " +
                                            skipped_palettes.join(", ") + ".</p>" +
                                            "<p>Select palettes that use only H and O channels, for example HOO.</p>";
                  return;
            }
      }
      var batch_image_cnt = 0;
      var first_crop_info_name = null;
      for (var i = 0; i < this.global.narrowBandPalettes.length; i++) {
            console.writeln("autointegrateNarrowbandPaletteBatch loop ", i);
            if (run_palettes.includes(this.global.narrowBandPalettes[i].name)) {
                  if (auto_continue) {
                        this.util.ensureDialogFilePath("narrowband batch result files");
                        var txt = "Narrowband palette " + this.global.narrowBandPalettes[i].name + " batch autocontinue";
                  } else {
                        var txt = "Narrowband palette " + this.global.narrowBandPalettes[i].name + " batch run";
                  }
                  this.par.narrowband_mapping.val = this.global.narrowBandPalettes[i].name;
                  this.par.custom_R_mapping.val = this.global.narrowBandPalettes[i].R;
                  this.par.custom_G_mapping.val = this.global.narrowBandPalettes[i].G;
                  this.par.custom_B_mapping.val = this.global.narrowBandPalettes[i].B;
                  this.util.addProcessingStepAndStatusInfo("Narrowband palette " + this.global.narrowBandPalettes[i].name + " batch using " + this.par.custom_R_mapping.val + ", " + this.par.custom_G_mapping.val + ", " + this.par.custom_B_mapping.val);

                  this.flowchart.flowchartReset();

                  this.batch_crop_info_name = first_crop_info_name;
                  this.batch_warning = skipped_palettes.length > 0 ? skipped_txt : null;
                  try {
                        var finalImageId = this.autointegrateProcessingEngine(parent, auto_continue, this.util.is_narrowband_option(), txt);
                  } finally {
                        this.batch_crop_info_name = null;
                        this.batch_warning = null;
                  }
                  if (finalImageId == null) {
                        this.util.throwFatalError("Narrowband palette batch could not process all palettes");
                  }
                  // rename and save the final image
                  var image_name = this.narrowbandPaletteBatchFinalImage(this.global.narrowBandPalettes[i].name, this.util.ensure_win_prefix(finalImageId), false);
                  this.util.batchWindowSetPosition(image_name, batch_image_cnt);
                  batch_image_cnt++;
                  if (this.util.findWindow(this.util.ensure_win_prefix(finalImageId) + "_enh") != null) {
                        image_name = this.narrowbandPaletteBatchFinalImage(this.global.narrowBandPalettes[i].name, this.util.ensure_win_prefix(finalImageId) + "_enh", true);
                        this.util.batchWindowSetPosition(image_name, batch_image_cnt);
                        batch_image_cnt++;
                  }
                  if (first_crop_info_name == null) {
                        first_crop_info_name = this.crop_lowClipImageName;
                  }
                  // next runs are always auto_continue
                  console.writeln("autointegrateNarrowbandPaletteBatch:set auto_continue = true");
                  auto_continue = true;
                  // close all but integrated images
                  console.writeln("autointegrateNarrowbandPaletteBatch:close all windows, keep integrated images");
                  this.util.closeAllWindows(true, true);
            }
            if (this.global.cancel_processing) {
                  console.writeln("Processing cancelled!");
                  break;
            }
      }
      this.util.addProcessingStep("Narrowband palette batch completed");
}

findStarImageIdEx(starless_id, stars_id, use_re)
{
      if (stars_id != starless_id) {
            console.writeln("findStarImageId try " + stars_id)
            if (use_re) {
                  var w = this.util.findWindowRe(stars_id);
            } else {
                  var w = this.util.findWindow(stars_id);
            }
            if (w != null) {
                  return w.mainView.id;
            }
      }
      return null;
}

findStarImageId(starless_id, original_id)
{
      console.noteln("Try to find stars image for starless image " + starless_id)
      var stars_id = this.findStarImageIdEx(starless_id, starless_id.replace("starless", "stars"), false);
      if (stars_id != null) {
            return stars_id;
      }
      stars_id = this.findStarImageIdEx(starless_id, starless_id + "_stars", false);
      if (stars_id != null) {
            return stars_id;
      }
      stars_id = this.findStarImageIdEx(starless_id, starless_id.replace(/starless_edit[1-9]*/g, "stars"), false);
      if (stars_id != null) {
            return stars_id;
      }
      stars_id = this.findStarImageIdEx(starless_id, starless_id.replace(/starless_[1-9]*/g, "stars"), false);
      if (stars_id != null) {
            return stars_id;
      }
      stars_id = this.findStarImageIdEx(starless_id, starless_id.replace(/starless$/g, "stars"), false);
      if (stars_id != null) {
            return stars_id;
      }
      stars_id = this.findStarImageIdEx(starless_id, starless_id.replace(/starless.*/g, "stars"), false);
      if (stars_id != null) {
            return stars_id;
      }
      const find_id = starless_id.replace(/starless.*/g, "stars");
      if (find_id != starless_id) {
            const re = new RegExp(find_id + ".*");
            stars_id = this.findStarImageIdEx(starless_id, re, true);
            if (stars_id != null) {
                  return stars_id;
            }
      }
      return null;
}

combineStarsAndStarless(stars_combine, starless_id, stars_id)
{
      var createNewImage = true;

      /* Restore stars by combining starless image and stars. */
      this.util.addProcessingStepAndStatusInfo("Combining starless and star images using " + stars_combine);
      if (stars_id == null) {
            if (this.par.enhancements_combine_stars_image.val != "" && this.par.enhancements_combine_stars_image.val != 'Auto') {
                  stars_id = this.par.enhancements_combine_stars_image.val;           
            } else {
                  stars_id = this.findStarImageId(starless_id);
            }
      }
      if (stars_id == null) {
            this.util.throwFatalError("Could not find starless image for star image " + starless_id);
      }
      this.util.addProcessingStepAndStatusInfo("Combining " + starless_id + " and " + stars_id + " using " + stars_combine);
      switch (stars_combine) {
            case 'Screen':
                  var new_id = this.runPixelMathSingleMappingEx(
                                    starless_id, 
                                    "combine stars+starless",
                                    "combine(" + starless_id + ", " + stars_id + ", op_screen())",
                                    createNewImage);
                  break;
            case 'Lighten':
                  var new_id = this.runPixelMathSingleMappingEx(
                                    starless_id, 
                                    "combine stars+starless",
                                    "max(" + starless_id + ", " + stars_id + ")",
                                    createNewImage);
                  break;
            case 'Add':
            default:
                  var new_id = this.runPixelMathSingleMappingEx(
                                    starless_id, 
                                    "combine stars+starless",
                                    starless_id + " + " + stars_id,
                                    createNewImage);
                  break;
      }

      if (this.par.enhancements_combine_stars_reduce.val != 'None') {
            this.enhancements.smallerStarsBillsPixelmathMethod(new_id, starless_id);
      }

      return new_id;
}

/* Copy gradient corrected channel images to map images.
 */
copyGCtoMapImage(win, base_id)
{
      var map_id = this.ppar.win_prefix + base_id + "_map";
      console.writeln("copyGCtoMapImage: " + win.mainView.id + " to " + map_id);
      this.util.copyWindow(win, map_id);
      this.global.temporary_windows[this.global.temporary_windows.length] = map_id;
      return map_id;
}

/* Map gradient corrected channel images to start images.
 */
mapGCchannels()
{
      if (this.L_GC_start_win != null) {
            this.L_id = this.copyGCtoMapImage(this.L_GC_start_win, "Integration_L");
      }
      if (this.R_GC_start_win != null) {
            this.R_id = this.copyGCtoMapImage(this.R_GC_start_win, "Integration_R");
      }
      if (this.G_GC_start_win != null) {
            this.G_id = this.copyGCtoMapImage(this.G_GC_start_win, "Integration_G");
      }
      if (this.B_GC_start_win != null) {
            this.B_id = this.copyGCtoMapImage(this.B_GC_start_win, "Integration_B");
      }
      if (this.H_GC_start_win != null) {
            this.H_id = this.copyGCtoMapImage(this.H_GC_start_win, "Integration_H");
      }
      if (this.S_GC_start_win != null) {
            this.S_id = this.copyGCtoMapImage(this.S_GC_start_win, "Integration_S");
      }
      if (this.O_GC_start_win != null) {
            this.O_id = this.copyGCtoMapImage(this.O_GC_start_win, "Integration_O");
      }
      if (this.RGB_GC_start_win != null) {
            this.RGB_id = this.copyGCtoMapImage(this.RGB_GC_start_win, "Integration_RGB");
      }
}

// Support functions of automatic crop
make_full_image_list()
{
      let All_images = this.init_images();
      if (this.L_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.L_images.images)
      }
      if (this.R_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.R_images.images);
      }
      if (this.G_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.G_images.images);
      }
      if (this.B_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.B_images.images);
      }
      if (this.H_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.H_images.images);
      }
      if (this.S_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.S_images.images);
      }
      if (this.O_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.O_images.images);
      }
      if (this.C_images.images.length > 0) {
            All_images.images = All_images.images.concat(this.C_images.images);
      }
      return All_images;
}

pointIsValidCrop(p)
{
      if (this.par.crop_use_rejection_low.val) {
            return p <= this.par.crop_rejection_low_limit.val;
      } else {
            return p > 0.0;
      }
}

// Find borders starting from a mid point and going up/down
find_up_down(image,col)
{
      let row_mid = Math.floor(image.height / 2);
      let row_up = 0;
      let cnt = 0;
      for (let row=row_mid; row>=0; row--) {
            let p = image.sample(col, row);
            if (!this.pointIsValidCrop(p)) {
                  cnt++;
                  console.writeln("find up: non-valid pixel at col ", col, " row ", row, " cnt ", cnt, " p ", p);
            } else {
                  cnt = 0;
            }
            if (cnt > this.par.crop_tolerance.val) {
                  row_up = row+1;
                  console.writeln("find up: over tolerance value ", this.par.crop_tolerance.val, " crop edge at row ", row_up, " (", row_up, " pixels from top)");
                  break;
            }
      }
      let row_down = image.height-1;
      cnt = 0;
      for (let row=row_mid; row<image.height; row++) {
            let p = image.sample(col, row);
            if (!this.pointIsValidCrop(p)) {
                  cnt++;
                  console.writeln("find down: non-valid pixel at col ", col, " row ", row, " cnt ", cnt, " p ", p);
            } else {
                  cnt = 0;
            }
            if (cnt > this.par.crop_tolerance.val) {
                  row_down = row-1;
                  console.writeln("find down: over tolerance value ", this.par.crop_tolerance.val, " crop edge at row ", row_down, " (", image.height-1-row_down, " pixels from bottom)");
                  break;
            }
      }
      if (this.par.debug.val) console.writeln("DEBUG find_up_down: at col ", col," extent up=", row_up, ", down=", row_down);
      return [row_up, row_down];
}

// Find borders starting from a mid point and going left/right
find_left_right(image,row)
{
      let col_mid = Math.floor(image.width / 2);
      let col_left = 0;
      let cnt = 0;
      for (let col=col_mid; col>=0; col--) {
            let p = image.sample(col, row);
            if (!this.pointIsValidCrop(p)) {
                  cnt++;
                  console.writeln("find left: non-valid pixel at col ", col, " row ", row, " cnt ", cnt, " p ", p);
            } else {
                  cnt = 0;
            }
            if (cnt > this.par.crop_tolerance.val) {
                  col_left = col+1;
                  console.writeln("find left: over tolerance value ", this.par.crop_tolerance.val, " crop edge at col ", col_left, " (", col_left, " pixels from left)");
                  break;
            }
      }
      let col_right = image.width-1;
      cnt = 0;
      for (let col=col_mid; col<image.width; col++) {
            let p= image.sample(col, row);
            if (!this.pointIsValidCrop(p)) {
                  cnt++;
                  console.writeln("find right: non-valid pixel at col ", col, " row ", row, " cnt ", cnt);
            } else {
                  cnt = 0;
            }
            if (cnt > this.par.crop_tolerance.val) {
                  col_right = col-1;
                  console.writeln("find right: over tolerance value ", this.par.crop_tolerance.val, " crop edge at col ", col_right, " (", image.width-1-col_right, " pixels from right)");
                  break;
            }
      }
      if (this.par.debug.val) console.writeln("DEBUG find_left_right: at row ", row," extent left=", col_left, ", right=", col_right);
      return [col_left, col_right];
}

findMaximalBoundingBox(lowClipImage)
{
      let col_mid = Math.floor(lowClipImage.width / 2);
      let row_mid = Math.floor(lowClipImage.height / 2);
      if (this.par.debug.val) {
            console.writeln("DEBUG findMaximalBoundingBox col_mid=",col_mid,",row_mid=",row_mid);
      }

      // Check that the starting point is valid
      let p = lowClipImage.sample(col_mid, row_mid);
      if (!this.pointIsValidCrop(p)) {
            col_mid = Math.floor(lowClipImage.width / 2) + 10;
            row_mid = Math.floor(lowClipImage.height / 2) + 10;
            p = lowClipImage.sample(col_mid, row_mid);
      }
      if (!this.pointIsValidCrop(p)) {
            col_mid = Math.floor(lowClipImage.width / 2) - 10;
            row_mid = Math.floor(lowClipImage.height / 2) - 10;
            p = lowClipImage.sample(col_mid, row_mid);
      }
      if (!this.pointIsValidCrop(p)) {
            // Could also accept a % of rejection
            return { box: null, crop_errors: "Middle pixel not valid in integration of lowest value for Crop, possibly not enough overlap" };
      }

      // Find extent of black area at mid points (the black points nearest to the border)
      var [top,bottom] = this.find_up_down(lowClipImage,col_mid);
      var [left,right] = this.find_left_right(lowClipImage,row_mid);

      if (this.par.debug.val) {
            console.writeln("DEBUG findMaximalBoundingBox top=",top,",bottom=",bottom,",left=",left,",right=",right);
      }

      return { box: [top,bottom,left,right], crop_errors: '' };
}

// Find the bounding box of the area without rejected image, starting from the
// middle point.

/* 
 * Assumptions:
 * It is assumed that the valid area obeys the following assumptions:
 * - The valid area is the area where all images are contributing (integrated value >0)
 *   (if needed remove badly aligned images before processing using Blink)
 * - The point at the center of the image is always valid (otherwise the process fails).
 * - The valid area is contiguous and no line from the center of the image to any valid point
 *   crosses an invalid area (a pretty reasonable assumption for any usable image),
 *   but CosmeticCorrection may have to be applied in some case.
 * - The valid area will be rectangular and parallel to the borders of the image.
 * With these assumptions there is generally not a single possible rectangular area
 * (think of an image inside a circle of valid points), the algorithm assumes that the valid area is 
 * "reasonable", that is a few percent smaller than the full image. In extreme cases
 * the selected area will work but may not be optimal. This should not be the case
 * for any common image.
 * 
 * Algorithm: 
 * Because the center point must be included, the maximum border are at the last
 * valid point going up/down and left/right from the center point. This defines
 * the initial top,bottom,left and right.
 * These top,bottom,left and right lines will be moved inwards as needed to ensure that
 * the four corners are valid point.
 * There is a loop that:
 * - Find the points at the intersection of top,bottom,left and right.
 * - Check if the points are valid
 * - Move the two adjacent lines of top,bottom,left or right inwards if the point is
 *   invalid and redo a test.
 * Each point is tested and moved in turn while they are invalid. When the four points 
 * are valid, then the smallest top,bottom,left and right are considered valid.
 * Because we are limited by both the intersection of the center lines and the valid 
 * corners, the algorithm works for border that are oblique lines, concave lines or convex
 * lines.
 * A final pass is done on each side to handle possible wiggles (pretty irregular borders
 * with some invalid points inside the bounding box). Each border is reduced until
 * the full border is valid.  This handles small irregularities (up to 100 pixels)
 * that are contiguous to a border.
 * NOTE: The previous algorithm used the rejection map, this may be more reliable but creates
 * more intermediate images, is slower in some cases and result in an inconvenient crop reference image.
*/
findBounding_box(lowClipImageWindow)
{
      let image = lowClipImageWindow.mainView.image;
      let crop_success = true;
      let crop_errors = "";

      console.noteln("Finding valid bounding box for image ", lowClipImageWindow.mainView.id, 
            " (", image.width, "x" , image.height + ")");

      let res = this.findMaximalBoundingBox(image);
      let box = res.box;
      let full_box = [0, image.width-1, 0, image.height-1];
      if (box == null) {
            return { success: false, box: full_box, crop_errors: res.crop_errors };
      }
      let [top_row,bottom_row,left_col,right_col] = box;

      // Initialize the points at the maximum possible extend of the image,
      // typically some or all will be invalid (not black).
           
      // Find the first valid point moving inwards
     
      let left_top_valid = false;
      let right_top_valid = false;
      let left_bottom_valid = false;
      let right_bottom_valid = false;

      // Points are reused in the loop below with moveTo, they are not
      // JavaScript objects and creating a lot of them is slow to clean up.
      let left_top = new Point(left_col,top_row);
      let right_top = new Point(right_col,top_row);
      let left_bottom = new Point(left_col, bottom_row);
      let right_bottom = new Point(right_col,bottom_row);

      left_top_valid = this.pointIsValidCrop(image.sample(left_top));
      right_top_valid =  this.pointIsValidCrop(image.sample(right_top));
      left_bottom_valid =  this.pointIsValidCrop(image.sample(left_bottom));
      right_bottom_valid =  this.pointIsValidCrop(image.sample(right_bottom));

      let corner = 0;
      let all_valid = true;
      for (;;)
      {  
            switch (corner) {

                  case (0):
                        {
                              // If not yet valid, check if the current point is valid
                              if (!left_top_valid) {
                                    left_top.moveTo(left_col,top_row);
                                    left_top_valid = this.pointIsValidCrop(image.sample(left_top)); 
                                    // if invalid move the corner inwards
                                    if (!left_top_valid)
                                    {
                                          all_valid= false;
                                          left_col = left_col+1;
                                          top_row = top_row+1;
                                    }
                              }
                        }
                        break;

                  case (1):
                        {
                              // If not yet valid, check if the current point is valid
                              if (!right_bottom_valid) {
                                    right_bottom.moveTo(right_col,bottom_row);
                                    right_bottom_valid = this.pointIsValidCrop(image.sample(right_bottom)); 
                                    // if invalid move the corner inwards
                                    if (!right_bottom_valid)
                                    {
                                          all_valid= false;
                                          right_col = right_col-1;
                                          bottom_row = bottom_row-1;
                                    }
                              }
                        }
                        break;

                  case (2):
                        {
                              // If not yet valid, check if the current point is valid
                              //
                              if (!left_bottom_valid) {
                                    left_bottom.moveTo(left_col,bottom_row);
                                    left_bottom_valid = this.pointIsValidCrop(image.sample(left_bottom)); 
                                    // if invalid move the corner inwards
                                    if (!left_bottom_valid)
                                    {
                                          all_valid= false;
                                          left_col = left_col+1;
                                          bottom_row = bottom_row-1;
                                    }
                              }
                        }
                        break;

                  case (3):
                        {
                              // If not yet valid, check if the current point is valid
                              //
                              if (!right_top_valid) {
                                    right_top.moveTo(right_col,top_row);
                                    right_top_valid = this.pointIsValidCrop(image.sample(right_top)); 
                                    // if invalid move the corner inwards
                                    if (!right_top_valid)
                                    {
                                          all_valid= false;
                                          right_col = right_col-1;
                                          top_row = top_row+1;
                                    }
                              }
                        }
                        break;
             } // switch

            if (left_col >= right_col || top_row >= bottom_row) {
                  // Borders moved past each other
                  return { success: false, box: full_box, crop_errors: "Crop failed, no valid area found for crop." };
            }

            corner ++;
            // Check end of cycle
            if (corner>3) {
                  if (all_valid) {
                        break;
                  }
                  corner = 0;
                  all_valid = true;
            }

      } // for

      // Show the valid points for this.par.debug.val - NOTE: The borders may be smaller as once a point is found as valid, it is not
      // recalculated.
      if (this.par.debug.val) console.writeln("DEBUG findBounding_box - valid points LT=",left_top,",RT=",right_top,",LB=",left_bottom,",RB=",right_bottom)

      // Check that the while line at the border is valid, in case the border is wiggly
      let [original_left_col, original_right_col, original_top_row, original_bottom_row] = [left_col, right_col, top_row, bottom_row];

      let number_cycle = 0;
      let any_border_inwards = false;
      for (;;) {
            if (left_col >= right_col || top_row >= bottom_row) {
                  // Borders moved past each other
                  return { success: false, box: full_box, crop_errors: "Crop failed, no valid area found for crop." };
            }
            // Ensure that we terminate in case of unreasonable borders
            number_cycle += 1;
            if (number_cycle>100) 
            {
                  crop_errors = "Crop failed, borders too wiggly for crop after " + number_cycle + " cycles."; 
                  crop_success = false;
                  break;
            }

            let all_valid = true;
            let non_valid_count_limit = 1;

            // Check if left most column is entirely valid
            let left_col_valid = true;
            let non_valid_count = 0;
            for (let i=top_row; i<=bottom_row; i++)
            {
                  left_col_valid = left_col_valid && this.pointIsValidCrop(image.sample(left_col,i));
                  if (left_col_valid) {
                        non_valid_count = 0;
                  } else if (non_valid_count > non_valid_count_limit) {
                        left_col_valid = false;
                        break;
                  } else {
                        non_valid_count++;
                        left_col_valid = true;
                  }
            }
            if (! left_col_valid) 
            {
                  left_col = left_col + 1;
                  any_border_inwards = true;
                  all_valid = false;
            }

            // Check if right most column is entirely valid
            let right_col_valid = true;
            non_valid_count = 0;
            for (let i=top_row; i<=bottom_row; i++)
            {
                  right_col_valid = right_col_valid && this.pointIsValidCrop(image.sample(right_col,i));
                  if (right_col_valid) {
                        non_valid_count = 0;
                  } else if (non_valid_count > non_valid_count_limit) {
                        right_col_valid = false;
                        break;
                  } else {
                        non_valid_count++;
                        right_col_valid = true;
                  }
            }
            if (! right_col_valid) 
            {
                  right_col = right_col -1;
                  any_border_inwards = true;
                  all_valid = false;
            }

            // Check if top most column is entirely valid
            let top_row_valid = true;
            non_valid_count = 0;
            for (let i=left_col; i<=right_col; i++)
            {
                  top_row_valid = top_row_valid && this.pointIsValidCrop(image.sample(i,top_row));
                  if (top_row_valid) {
                        non_valid_count = 0;
                  } else if (non_valid_count > non_valid_count_limit) {
                        top_row_valid = false;
                        break;
                  } else {
                        non_valid_count++;
                        top_row_valid = true;
                  }
            }
            if (! top_row_valid) 
            {
                  top_row = top_row + 1;
                  any_border_inwards = true;
                  all_valid = false;
            }
            
            // Check if bottom most column is entirely valid
            let bottom_row_valid = true;
            non_valid_count = 0;
            for (let i=left_col; i<=right_col; i++)
            {
                  bottom_row_valid = bottom_row_valid && this.pointIsValidCrop(image.sample(i,bottom_row));
                  if (bottom_row_valid) {
                        non_valid_count = 0;
                  } else if (non_valid_count > non_valid_count_limit) {
                        bottom_row_valid = false;
                        break;
                  } else {
                        non_valid_count++;
                        bottom_row_valid = true;
                  }
            }
            if (! bottom_row_valid) 
            {
                  bottom_row = bottom_row -1;
                  any_border_inwards = true;
                  all_valid = false;
            }
            
            if (all_valid) {
                  break;
            }
      }
      
      if (any_border_inwards)
      {
            console.noteln("Borders reduced due to wiggles, ", number_cycle, " cycles of border reduction.");
            if (original_left_col != left_col) {
                  console.noteln("Left column moved from ", original_left_col, " to ", left_col);
            }
            if (original_right_col != right_col) {
                  console.noteln("Right column moved from ", original_right_col, " to ", right_col);
            }
            if (original_top_row != top_row) {
                  console.noteln("Top row moved from ", original_top_row, " to ", top_row);
            }
            if (original_bottom_row != bottom_row) {
                  console.noteln("Bottom row moved from ", original_bottom_row, " to ", bottom_row);
            }
      } else {
            console.noteln("Borders validated, no wiggle found");
      }
 
      // Log the area of interest
      let nmb_cols = right_col-left_col;
      let nmb_rows = bottom_row - top_row;

      console.noteln("Bounding box for crop: rows ", top_row ," to ", bottom_row, ", columns ", 
            left_col, " to  ",right_col, ",  area=", nmb_cols,"x",nmb_rows);
      return { success: crop_success, box: [left_col, right_col, top_row, bottom_row], crop_errors: crop_errors };
}

// We negate the crop amount here to match the requirement of the process Crop
createCrop(left,top,right,bottom)
{
      var P = new Crop;
      P.leftMargin = -left;
      P.topMargin = -top;
      P.rightMargin = -right;
      P.bottomMargin = -bottom;
      P.mode = Crop.AbsolutePixels;
      // Irrelevant
      P.xResolution = 72.000;
      P.yResolution = 72.000;
      P.metric = false;
      P.forceResolution = false;
      // Irrelevant
      P.red = 0.000000;
      P.green = 0.000000;
      P.blue = 0.000000;
      P.alpha = 1.000000;
      P.noGUIMessages = true;
      return P;
}


// Crop an image if it exists
cropImageIf(id, show_in_flowchart = true)
{
      if (this.par.debug.val) console.writeln("cropImageIf ", id);
      var window = this.util.findWindow(id);
      var truncate_amount = this.crop_truncate_amount;
      if (window == null) { 
            console.writeln("cropImageIf, window == null");
            return false;
      }
      if (truncate_amount == null) {
            console.writeln("cropImageIf, truncate_amount == null");
            return false;
      }
      if (this.util.findKeywordName(window, "AutoCrop")) {
            console.writeln("Image ", window.mainView.id, " already cropped, skipping crop");
            return true;
      }
      if (show_in_flowchart) {
            var node = this.flowchart.flowchartOperation("Crop");
      } else {
            var node = null;
      }
      if (this.global.get_flowchart_data) {
            console.writeln("cropImageIf, flowchart data, mark as done");
            this.util.setFITSKeyword(window, "AutoCrop", "true", "Image cropped by AutoIntegrate");
            return true;
      }

      let [left_truncate,top_truncate,right_truncate,bottom_truncate] = truncate_amount;
      console.writeln("Truncate image ", window.mainView.id, " by: top ", top_truncate, ", bottom, ", 
            bottom_truncate, ", left ", left_truncate, ", right ",right_truncate);
      
      let crop = this.createCrop(left_truncate,top_truncate,right_truncate,bottom_truncate);

      window.mainView.beginProcess(UndoFlag.NoSwapFile);  
      crop.executeOn(window.mainView, false);  
      window.mainView.endProcess();

      // Add keyword to indicate that the image has been cropped
      this.util.setFITSKeyword(window, "AutoCrop", "true", "Image cropped by AutoIntegrate");

      this.printAndSaveProcessValues(crop, this.findChannelFromNameIf(window.mainView.id), window.mainView.id);
      this.engine_end_process(node, window, "Crop");

      if (this.par.save_cropped_images.val) {
            var win_id = window.mainView.id;
            var crop_id = this.util.replacePostfixOrAppend(win_id, ["_map"], "_crop");
            console.writeln("Save cropped image " + win_id + " as " + crop_id);
            this.util.copyWindowEx(window, crop_id, true);
            this.save_id_list.push([win_id, crop_id]);
      }

      return true;
}

calculate_crop_amount(lowClipImageName, integratedImageName, crop_auto_continue)
{
      let crop_errors = "";
      let lowClipImageWindow = this.util.findWindowOrFile(lowClipImageName);
      if (lowClipImageWindow == null) {
            this.util.throwFatalError("Crop failed to find image " + lowClipImageName);
      }
      let integratedImageWindow = this.util.findWindow(integratedImageName);
      if (integratedImageWindow == null) {
            this.util.throwFatalError("Crop failed to find image " + integratedImageWindow);
      }

      if (crop_auto_continue && !this.par.cropinfo_only.val) {
            let preview = lowClipImageWindow.previewById("crop");
            if (preview.isNull) {
                  this.util.throwFatalError("Error: crop preview not found from " + lowClipImageWindow.mainView.id);
            }
            var rect = lowClipImageWindow.previewRect(preview);
            var success = true;
            var bounding_box = [ rect.x0, rect.x1, rect.y0, rect.y1 ];
            console.writeln("Using crop preview bounding box " + JSON.stringify(bounding_box));
      } else {
            var res = this.findBounding_box(lowClipImageWindow);
            var success = res.success;
            var bounding_box = res.box;
            crop_errors = res.crop_errors;
            console.writeln("Calculated crop preview bounding box " + JSON.stringify(bounding_box));
      }
      let [left_col, right_col, top_row, bottom_row] = bounding_box;
      
      if (!crop_auto_continue) {
            // Preview for information to the user only
            // with auto continue we assume that the preview is already there
            // We use integrated image for crop info as it better shows the actual cropping in the image
            console.writeln("Creating crop preview");
            integratedImageWindow.createPreview( left_col, top_row, right_col, bottom_row, "crop" );
            if (this.par.cropinfo_only.val && lowClipImageName != integratedImageName) {
                  // For information  purposes, add preview also to a separate rejection_low image.
                  lowClipImageWindow.createPreview( left_col, top_row, right_col, bottom_row, "crop" );
            }
      }
      
      // Calculate how much to truncate as used for the Crop process (except Crop want it negative)
      let full_image = lowClipImageWindow.mainView.image
      let top_truncate = top_row;
      let bottom_truncate = full_image.height - bottom_row;
      let left_truncate = left_col;
      let right_truncate = full_image.width - right_col;
      let truncate_amount = [left_truncate,top_truncate,right_truncate,bottom_truncate];
      console.noteln("Will truncate images by: top ", top_truncate, ", bottom, ", 
            bottom_truncate, ", left ", left_truncate, ", right ",right_truncate);
      
      
      // Calculate a percentage of truncation along axis and area for information purpose
      let x_truncate = left_truncate+right_truncate;
      let y_truncate = top_truncate+bottom_truncate;
      let x_truncate_percent = 100*(x_truncate/full_image.width);
      let y_truncate_percent = 100*(y_truncate/full_image.height);
      let new_area = (right_col-left_col+1) * (bottom_row-top_row+1);
      let full_area = full_image.width*full_image.height;
      let area_truncate_percent = 100*((full_area-new_area) / full_area);
      var txt = "Truncate percentages: width by " + x_truncate_percent.toFixed(1) +"%, height by " + y_truncate_percent.toFixed(1) + 
                "%, area by " + area_truncate_percent.toFixed(1) + "%";
      if (x_truncate_percent > this.par.crop_check_limit.val || y_truncate_percent > this.par.crop_check_limit.val || area_truncate_percent > this.par.crop_check_limit.val) {
            if (crop_errors != "") {
                  crop_errors = crop_errors + "\n";
            }      
            crop_errors = crop_errors + "Warning: Cropped more than " + this.par.crop_check_limit.val + "% of the image, please check the crop preview. " + this.crop_suggestion_txt;
            crop_errors = crop_errors + "\n" + "Warning: " + txt;
      } else {
            console.noteln(txt);
      }

      return { success: success,  truncate_amount: truncate_amount, crop_errors: crop_errors };
}

// Find the crop area and crop all channel images
createCropInformationEx()
{
      // Make integration low
      let all_images = this.make_full_image_list();
      console.noteln("Finding common area for ",all_images.images.length, " images (all channels) ")
      let images = all_images.images;
      if (images == null || images.length == 0) {
            return;
      }
      if (this.global.get_flowchart_data) {
            this.crop_truncate_amount = "Yes";
            this.crop_lowClipImageName = this.ppar.win_prefix + this.global.crop_info_image_name;
            return;
      }

      var res = this.runImageIntegrationForCrop(images);

      if (this.par.crop_use_rejection_low.val && !this.global.get_flowchart_data) {
            /* Use low rejection map to calculate crop. 
             */
            let integratedImageName = res.integrated_image_id;
            let integratedImageWindow = this.util.findWindow(integratedImageName);
            if (integratedImageWindow == null) {
                  this.util.throwFatalError("Crop failed to find image " + integratedImageName);
            }
            let lowClipImageName = res.rejection_map_id;
            let lowClipImageWindow = this.util.findWindow(lowClipImageName);
            if (lowClipImageWindow == null) {
                  this.util.throwFatalError("Crop failed to find image " + lowClipImageName);
            }
            var res = this.calculate_crop_amount(lowClipImageName, integratedImageName, false);
            if (res.success) {
                  this.util.addWarningStatus(res.crop_errors);
            } else {      
                  this.util.addCriticalStatus(res.crop_errors);
                  this.util.addCriticalStatus("No cropping done. "+ this.crop_suggestion_txt); 
            }

            if (!this.par.cropinfo_only.val) {
                  // Close low rejection map window
                  this.util.closeOneWindow(lowClipImageWindow);
            }

            this.crop_truncate_amount = res.success ? res.truncate_amount : null;    // null, no cropping
            this.crop_lowClipImageName = integratedImageName; // crop info is saved to integrated image

      } else {
            /* Use integrated image to calculate crop. 
             */
            let lowClipImageName = res.integrated_image_id;
            let lowClipImageWindow = this.util.findWindow(lowClipImageName);
            if (lowClipImageWindow == null) {
                  this.util.throwFatalError("Crop failed to find image " + lowClipImageName);
            }

            // Make a copy of the integrated image
            let lowClipImageWindowCopy = this.util.copyWindowEx(lowClipImageWindow, this.util.ensure_win_prefix(lowClipImageName + "_tmp"), true);

            var res = this.calculate_crop_amount(lowClipImageWindowCopy.mainView.id, lowClipImageWindowCopy.mainView.id, false);
            if (!res.success) {
                  // Try with noise reduction
                  console.noteln("Crop failed, trying with noise reduction for cropped image");
                  // Close copy image since we have added crop preview into image
                  this.util.closeOneWindow(lowClipImageWindowCopy);
                  // Make a new copy
                  lowClipImageWindowCopy = this.util.copyWindowEx(lowClipImageWindow, this.util.ensure_win_prefix(lowClipImageName + "_tmp2"), true);
                  // Run noise reduction
                  this.runMultiscaleLinearTransformReduceNoise(lowClipImageWindowCopy, null, 4);
                  // Crop again
                  res = this.calculate_crop_amount(lowClipImageWindowCopy.mainView.id, lowClipImageWindowCopy.mainView.id, false);
                  if (res.success) {
                        this.util.addWarningStatus("Crop succeeded after noise reduction but please check the crop amount in file " + lowClipImageName + ". If needed, adjust the crop manually and rerun the script using AutoContinue.");
                  }
            }
            if (res.success) {
                  this.util.addWarningStatus(res.crop_errors);
            } else {      
                  this.util.addCriticalStatus(res.crop_errors);
                  this.util.addCriticalStatus("No cropping done. " + this.crop_suggestion_txt); 
            }

            // Close original window
            this.util.closeOneWindow(lowClipImageWindow);

            // Rename copy to original name
            lowClipImageWindowCopy.mainView.id = lowClipImageName;

            this.crop_truncate_amount = res.success ? res.truncate_amount : null;    // null, no cropping
            this.crop_lowClipImageName = lowClipImageName;       // save the name for saving to disk
      }
      // Autostretch for the convenience of the user
      this.applyAutoSTF(
            this.util.findWindow(this.crop_lowClipImageName).mainView,
            this.global.DEFAULT_AUTOSTRETCH_SCLIP,
            this.global.DEFAULT_AUTOSTRETCH_TBGND,
            false,
            false);
      
      this.save_id_list.push([this.crop_lowClipImageName, this.crop_lowClipImageName]);  /* AutoCropInfo */
      this.crop_lowClipImage_changed = false;

      console.noteln("Generated data for cropping");
}

createCropInformation()
{
      this.util.addProcessingStepAndStatusInfo("Cropping all channel images to fully integrated area");

      this.createCropInformationEx();

      /* Luminance image may have been copied earlier in this.createChannelImages()
       * so we try to crop it here.
       */
      if (this.luminance_id != null) {
            this.flowchart.flowchartParentBegin("L");
            this.flowchart.flowchartChildBegin("L");
            if (this.cropImageIf(this.luminance_id)) {
                  if (0) {
                        // Do not save cropped luminance image, it can be saved with Save cropped images option.
                        // For stretching, it is better to use _processed images.
                        let L_win_crop = this.util.copyWindow(this.util.findWindow(this.luminance_id), this.util.ensure_win_prefix("Integration_L_crop"));
                        this.luminance_crop_id = L_win_crop.mainView.id;
                  }
            }
            this.flowchart.flowchartChildEnd("L");
            this.flowchart.flowchartParentEnd("L");
      }
}

findCropInformationAutoContinue()
{
      this.util.addProcessingStepAndStatusInfo("Cropping all channel images to fully integrated area in AutoContinue");
      let lowClipImageName = this.autocontinue_prefix + this.global.crop_info_image_name;
      if (this.util.findWindowOrFile(lowClipImageName) == null) {
            // Check also the old name of the crop info image
            let oldLowClipImageName = this.autocontinue_prefix + this.global.crop_info_image_name_old;
            if (this.util.findWindowOrFile(oldLowClipImageName) != null) {
                  lowClipImageName = oldLowClipImageName;
            } else if (this.batch_crop_info_name != null && this.util.findWindow(this.batch_crop_info_name) != null) {
                  // Start images of the first palette can have a different prefix
                  lowClipImageName = this.batch_crop_info_name;
                  console.writeln("Use crop information from the first palette, " + lowClipImageName);
            }
      }
      this.crop_lowClipImageName = lowClipImageName;       // save the name for minimizing
      var res = this.calculate_crop_amount(lowClipImageName, lowClipImageName, true);
      this.crop_truncate_amount = res.success ? res.truncate_amount : null;    // null, no cropping
      if (res.success) {
            this.util.addWarningStatus(res.crop_errors);
      } else {
            this.util.addCriticalStatus(res.crop_errors);
      }
}

createCropInformationAutoContinue()
{
      if (this.preprocessed_images != this.global.start_images.RGB
          && this.preprocessed_images != this.global.start_images.L_R_G_B)
      {
            console.writeln("Crop ignored in AutoContinue, only integrated channel images can be cropped.") ;
            return;
      }
      this.findCropInformationAutoContinue();
}

engineInit()
{
      if (this.global.debug) console.writeln("engineInit");
      this.util.init_pixinsight_version();
      if (this.global.AutoOutputDir == null) {
            this.util.setDefaultDirs();
      }
      this.initSPCCvalues();
      this.global.creating_mask = false;
      this.global.skip_process_value_save = false;
}

// Check possible conflicting settings before stating the processing
// Nete that checkOptions does similar things a bit later
check_engine_processing()
{
      if (this.global.debug) console.writeln("check_engine_processing");
      if (this.global.enhancements_target_image_id != "Auto" && this.global.enhancements_target_image_id != null) {
            console.criticalln("Enhancements target image can be used only with Apply button!");
            return false;
      }
      if (this.util.findWindowStartsWith("FastIntegrationMaster") != null) {
            console.criticalln("FastIntegrationMaster window found, please close it before running AutoIntegrate.");
            return false;
      }
      return true;
}

save_images_in_save_id_list()
{
      for (var i = 0; i < this.save_id_list.length; i++) {
            if (this.save_id_list[i][0] != this.save_id_list[i][1]) {
                  // We have made a copy of the image to this.save_id_list[i][1]
                  this.saveProcessedWindow(this.save_id_list[i][1]);
                  this.util.closeOneWindowById(this.save_id_list[i][1]);
            } else {
                  this.saveProcessedWindow(this.save_id_list[i][0], this.save_id_list[i][1]);
            }
       }
       this.save_id_list = [];
}

get_local_copies_of_parameters()
{
      this.local_RGB_stars = this.par.create_RGB_stars.val;
      this.local_narrowband_mapping = this.par.narrowband_mapping.val;
      this.local_L_mapping = this.par.custom_L_mapping.val;
      this.local_R_mapping = this.par.custom_R_mapping.val;
      this.local_G_mapping = this.par.custom_G_mapping.val;
      this.local_B_mapping = this.par.custom_B_mapping.val;
      this.local_image_stretching = this.resolveImageStretching();
      this.local_debayer_pattern = this.par.debayer_pattern.val;
      this.local_RGBHa_prepare_method = this.par.RGBHa_prepare_method.val;
      this.local_RGBHa_combine_method = this.par.RGBHa_combine_method.val;
}

// Error text when RGBHa star removal is requested but no star removal tool can be used.
// Tells if a tool was enabled but is not installed, check_available_processes() disables those.
RGBHaNoStarRemovalError()
{
      var missing = [];
      if (this.global.unavailable_processes.indexOf("StarXTerminator") != -1) {
            missing.push("StarXTerminator");
      }
      if (this.global.unavailable_processes.indexOf("StarNet2") != -1) {
            missing.push("StarNet2");
      }
      if (this.global.unavailable_processes.indexOf("MLStarExtraction") != -1) {
            missing.push("MLStarExtraction");
      }
      if (missing.length > 0) {
            return "RGBHa_remove_stars is set but " + missing.join(" and ") + (missing.length > 1 ? " are" : " is") + " not available";
      } else {
            return "RGBHa_remove_stars is set but no star removal tool (StarXTerminator, StarNet2 or MLStarExtraction) is enabled";
      }
}

// Returns true if a star removal tool is selected
isStarRemovalToolSelected()
{
      return this.par.use_starxterminator.val || this.par.use_starnet2.val || this.par.use_mlstarextraction.val;
}

// Returns true if a process can be created, i.e. it is installed.
isProcessAvailable(createProcess)
{
      try {
            createProcess();
            return true;
      } catch (e) {
            return false;
      }
}

// LocalContrastTransformation is included in PixInsight starting from version 1.9.6 build 1727
isLocalContrastTransformationAvailable()
{
      return this.isProcessAvailable(() => new LocalContrastTransformation);
}

// Record a decision made by an Auto option. what is the decided thing, choice is
// the selected value and reason tells why it was selected. Decisions are printed
// at the end of processing and saved to the final image history. A later decision
// on the same thing replaces the earlier one. If print is false the decision is
// only recorded, used when the caller already logs it.
addAutoDecision(what, choice, reason, print = true)
{
      if (this.global.get_flowchart_data) {
            // Decisions are made again during processing
            return;
      }
      var decision = { what: what, choice: choice, reason: reason };
      var index = this.auto_decisions.findIndex((d) => d.what == what);
      if (index >= 0) {
            this.auto_decisions[index] = decision;
      } else {
            this.auto_decisions.push(decision);
      }
      if (print) {
            console.noteln(this.autoDecisionText(decision));
      }
}

autoDecisionText(decision)
{
      return "Auto " + decision.what + ": " + decision.choice + (decision.reason ? " (" + decision.reason + ")" : "");
}

// Auto tool selection. If no tool is selected in a tool category, select
// the first available tool from candidates. Candidates are in priority order,
// AI based tools first. Automatically selected tool is marked with auto_selected
// so it is not saved as a user setting and it is cleared on the next run.
// If no tool is available the built-in processing is used.
resolveAutoTool(category, candidates)
{
      for (var i = 0; i < candidates.length; i++) {
            if (candidates[i].param.auto_selected) {
                  candidates[i].param.val = false;
                  candidates[i].param.auto_selected = false;
            }
      }
      for (var i = 0; i < candidates.length; i++) {
            if (candidates[i].param.val) {
                  // Tool selected by the user
                  return;
            }
      }
      for (var i = 0; i < candidates.length; i++) {
            if (candidates[i].ai && this.autoOptionsDisabledInTestMode() && !this.par.auto_builtin_tools_only.val) {
                  // In test mode Auto uses only non-AI tools so test results do not
                  // depend on installed tools. Tools can still be selected explicitly.
                  // Auto built-in tools only option overrides this so built-in AI tools
                  // like MLDenoise can be tested. Auto options in test mode option
                  // overrides this so all available tools can be tested.
                  continue;
            }
            if (candidates[i].external && this.par.auto_builtin_tools_only.val) {
                  // Auto uses only tools included in PixInsight
                  continue;
            }
            if (candidates[i].available()) {
                  candidates[i].param.val = true;
                  candidates[i].param.auto_selected = true;
                  // Tool is selected even if the category is not used so make it clear
                  // that this does not enable the processing
                  this.addAutoDecision(category + " tool", candidates[i].name, "best available tool, used if " + category + " is enabled");
                  return;
            }
      }
      this.addAutoDecision(category + " tool", "built-in processing", "no tool available");
}

// Resolve Auto selections in Settings / Tools to the best available tools.
// Candidate order must match the order of options in Settings / Tools.
// Candidates with ai: true are AI based tools, they are skipped in test mode
// unless the Auto built-in tools only or Auto options in test mode option is set.
// Candidates with external: true are not included in PixInsight, they are skipped
// with the Auto built-in tools only option.
resolveAutoTools()
{
      // Other gradient correction tools are selected only by the user
      this.resolveAutoTool("gradient correction", [
            { name: "GradientCorrection", param: this.par.use_gradientcorrection, available: () => this.global.is_gc_process },
            { name: "MultiscaleGradientCorrection", param: this.par.use_multiscalegradientcorrection, available: () => false },
            { name: "ABE", param: this.par.use_abe, available: () => false },
            { name: "DBE", param: this.par.use_dbe, available: () => false }
      ]);
      // MLDenoise keeps GPU memory reserved until PixInsight is closed, so NoiseXTerminator is first
      this.resolveAutoTool("noise removal", [
            { name: "NoiseXTerminator", ai: true, external: true, param: this.par.use_noisexterminator, available: () => this.isProcessAvailable(() => new NoiseXTerminator) },
            { name: "MLDenoise", ai: true, param: this.par.use_mldenoise,
              available: () => this.isMLModelSet(this.par.mldenoise_model_path, () => new MLDenoise) &&
                               this.isProcessAvailable(() => new MLDenoise) },
            { name: "DeepSNR", ai: true, external: true, param: this.par.use_deepsnr, available: () => this.isProcessAvailable(() => new DeepSNR) },
            { name: "MultiscaleLinearTransform", param: this.par.use_mlt_noise_reduction, available: () => true }
      ]);
      this.resolveAutoTool("star removal", [
            { name: "StarXTerminator", ai: true, external: true, param: this.par.use_starxterminator, available: () => this.isProcessAvailable(() => new StarXTerminator) },
            { name: "StarNet2", ai: true, external: true, param: this.par.use_starnet2, available: () => this.isProcessAvailable(() => new StarNet2) },
            { name: "MLStarExtraction", ai: true, param: this.par.use_mlstarextraction,
              available: () => this.isMLModelSet(this.par.mlstarextraction_model_path, () => new MLStarExtraction) &&
                               this.isProcessAvailable(() => new MLStarExtraction) }
      ]);
      this.resolveAutoTool("deconvolution", [
            { name: "BlurXTerminator", ai: true, external: true, param: this.par.use_blurxterminator, available: () => this.isProcessAvailable(() => new BlurXTerminator) },
            { name: "MultiscaleLinearTransform", param: this.par.use_mlt_sharpening, available: () => true }
      ]);
}

// Clear a value set by an Auto option so it is not used as a user setting
clearAutoSelected(param)
{
      if (param.auto_selected) {
            param.val = false;
            param.auto_selected = false;
      }
}

// In test mode Auto SPCC, Auto local normalization and Auto drizzle are not used
// and Auto tool selection skips AI tools so test results do not depend on the data,
// installed tools or databases, unless the Auto options in test mode option is set.
autoOptionsDisabledInTestMode()
{
      return this.global.testmode && !this.par.auto_options_in_testmode.val;
}

isAutoSPCC()
{
      return this.par.use_spcc.val && this.par.use_spcc.auto_selected;
}

// Auto SPCC. If SPCC is not selected by the user, use SPCC for RGB data.
// Not used with narrowband data. Must be called after channel mapping when we
// know if we process narrowband data. If image solving or SPCC fails, for example
// when no Gaia DR4/SP or DR3/SP database is installed, ColorCalibration is used instead.
// In test mode Auto SPCC is not used so test results do not depend on the
// installed database. SPCC can still be selected explicitly.
resolveAutoSPCC()
{
      if (this.par.use_spcc.val
          || !this.par.auto_spcc.val
          || this.par.skip_color_calibration.val
          || this.par.monochrome_image.val)
      {
            return;
      }
      var reason = null;
      if (this.process_narrowband) {
            reason = "narrowband data";
      } else if (this.autoOptionsDisabledInTestMode()) {
            reason = "test mode";
      }
      if (reason != null) {
            this.addAutoDecision("color calibration", "ColorCalibration", reason);
            return;
      }
      this.par.use_spcc.val = true;
      this.par.use_spcc.auto_selected = true;
      this.initSPCCvalues();
      this.addAutoDecision("color calibration", "SPCC", "RGB data");
}

// Auto selected SPCC could not be used, use ColorCalibration instead
autoSPCCFallback(reason)
{
      this.clearAutoSelected(this.par.use_spcc);
      this.initSPCCvalues();
      // Flowchart operations not yet run use now ColorCalibration
      this.flowchart.flowchartRenameOperations(this.autoColorCalibrationName, "ColorCalibration");
      this.flowchart.flowchartRenameOperations(this.autoColorCalibrationName + ":stars", "ColorCalibration:stars");
      this.addAutoDecision(this.auto_spcc_decision, "ColorCalibration", reason);
      this.util.addWarningStatus("Auto SPCC: " + reason + ", using ColorCalibration");
}

// Auto SPCC for the RGB stars image. With narrowband data Auto SPCC is not used
// for the main image, but the RGB stars image is created from RGB channels so
// Auto SPCC can be used for it. If used, SPCC is selected only while the RGB stars
// image is color calibrated, see endAutoSPCCForRGBStars.
// Returns true if SPCC is selected for the RGB stars image.
startAutoSPCCForRGBStars()
{
      if (this.par.use_spcc.val
          || !this.par.auto_spcc.val
          || this.par.skip_color_calibration.val
          || this.autoOptionsDisabledInTestMode())
      {
            return false;
      }
      this.auto_spcc_decision = "color calibration RGB stars";
      this.par.use_spcc.val = true;
      this.par.use_spcc.auto_selected = true;
      this.initSPCCvalues();
      this.addAutoDecision(this.auto_spcc_decision, "SPCC", "RGB stars image is RGB data");
      return true;
}

endAutoSPCCForRGBStars()
{
      // Remember if SPCC succeeded, then ColorCalibration is not run on stretched stars
      this.rgb_stars_auto_spcc_done = this.isAutoSPCC();
      this.clearAutoSelected(this.par.use_spcc);
      this.initSPCCvalues();
      this.auto_spcc_decision = "color calibration";
}

// Solve image for SPCC or Solve image option. With Auto selected SPCC a failed
// solve is not an error, ColorCalibration is used instead of SPCC.
solveImageForColorCalibration(id)
{
      if (this.isAutoSPCC() && !this.par.solve_image.val) {
            if (!this.imageSolver.runImageSolver(id, false)) {
                  this.autoSPCCFallback("image solving failed");
            }
      } else {
            this.imageSolver.runImageSolver(id);
      }
}

// Auto drizzle is considered when the option is set and drizzle is not selected by the user
isAutoDrizzleCandidate()
{
      return this.par.auto_drizzle.val && !this.par.use_drizzle.val;
}

// Reason why Auto drizzle cannot be used with the current settings, or null.
// These are known before processing so the flowchart generated before processing
// uses the same checks.
autoDrizzleSettingsReason()
{
      if (this.autoOptionsDisabledInTestMode()) {
            return "test mode";
      } else if (this.par.fast_mode.val) {
            return "fast mode";
      } else if (this.par.use_fastintegration.val) {
            return "FastIntegration";
      } else if (this.par.comet_align.val) {
            return "comet alignment";
      } else if (this.par.start_from_imageintegration.val) {
            return "start from ImageIntegration";
      } else if (this.par.skip_imageanalysis.val) {
            return "ImageAnalysis is not run";
      } else {
            return null;
      }
}

// Auto drizzle. Use drizzle if images are undersampled, there are enough images
// for drizzle in every filter and the drizzled image is not too large. Must be
// called after ImageAnalysis has measured median FWHM and before StarAlignment
// that generates drizzle data.
// filtered_lights has light files for each filter, fileNames are the files to be aligned.
resolveAutoDrizzle(filtered_lights, fileNames)
{
      const max_fwhm = 2.0;               // median FWHM in pixels, smaller values are undersampled
      const min_images = 20;              // minimum number of images in every filter
      const max_megapixels = 150;         // maximum size of drizzled image

      if (this.global.get_flowchart_data || !this.isAutoDrizzleCandidate()) {
            return;
      }
      var scale = this.par.drizzle_scale.val;
      var reason = this.autoDrizzleSettingsReason();
      if (reason == null) {
            if (this.medianFWHM == null) {
                  reason = "median FWHM not available";
            } else if (this.medianFWHM >= max_fwhm) {
                  reason = "median FWHM " + this.medianFWHM.toFixed(2) + " px, limit " + max_fwhm.toFixed(1) + " px";
            }
      }
      if (reason == null) {
            var allfilesarr = filtered_lights.allfilesarr;
            for (var i = 0; i < allfilesarr.length; i++) {
                  var count = allfilesarr[i].files.length;
                  if (count > 0 && count < min_images) {
                        reason = count + " images for filter " + allfilesarr[i].filter + ", need " + min_images;
                        break;
                  }
            }
      }
      if (reason == null) {
            var naxis1 = 0;
            var naxis2 = 0;
            var keywords = this.getFileKeywords(this.global.best_image);
            for (var i = 0; i < keywords.length; i++) {
                  if (keywords[i].name == "NAXIS1") {
                        naxis1 = parseInt(keywords[i].strippedValue.trim());
                  } else if (keywords[i].name == "NAXIS2") {
                        naxis2 = parseInt(keywords[i].strippedValue.trim());
                  }
            }
            var megapixels = naxis1 * naxis2 * scale * scale / 1000000;
            if (megapixels > max_megapixels) {
                  reason = "drizzled image would be " + Math.round(megapixels) + " megapixels, limit " + max_megapixels;
            }
      }
      if (reason == null && this.par.use_processed_files.val) {
            // Already aligned files are used as is, they must have drizzle data
            var aligned = this.getFileProcessedStatus(fileNames, '_r').processed;
            for (var i = 0; i < aligned.length; i++) {
                  if (!File.exists(File.changeExtension(aligned[i], ".xdrz"))) {
                        reason = "already aligned files have no drizzle data";
                        break;
                  }
            }
      }
      if (reason != null) {
            this.addAutoDecision("drizzle", "not used", reason);
            this.flowchart.flowchartRemoveOperations(this.autoDrizzleName);
            return;
      }
      this.par.use_drizzle.val = true;
      this.par.use_drizzle.auto_selected = true;
      this.addAutoDecision("drizzle", "scale " + scale, "median FWHM " + this.medianFWHM.toFixed(2) + " px, limit " + max_fwhm.toFixed(1) + " px");
      this.flowchart.flowchartRenameOperations(this.autoDrizzleName, "DrizzleIntegration");
}

// Auto local normalization is considered when the option is set and local normalization
// is not selected by the user
isAutoLocalNormalizationCandidate()
{
      return this.par.auto_local_normalization.val && !this.par.local_normalization.val;
}

// Reason why Auto local normalization cannot be used with the current settings, or null.
// These are known before processing so the flowchart generated before processing
// uses the same checks.
autoLocalNormalizationSettingsReason()
{
      if (this.autoOptionsDisabledInTestMode()) {
            return "test mode";
      } else if (this.par.fast_mode.val) {
            return "fast mode";
      } else if (this.par.use_fastintegration.val) {
            return "FastIntegration";
      } else {
            return null;
      }
}

// Count observing sessions in files using DATE-OBS. A new session starts when
// there is a gap of more than max_gap_hours between images.
// Returns 0 if DATE-OBS is missing from some file.
countObservingSessions(files, max_gap_hours)
{
      var jds = [];
      for (var i = 0; i < files.length; i++) {
            if (files[i].date_obs == null || files[i].date_obs == "") {
                  return 0;
            }
            try {
                  jds.push(Math.calendarTimeToJD(files[i].date_obs));
            } catch (e) {
                  console.writeln("countObservingSessions: invalid DATE-OBS " + files[i].date_obs + " in " + files[i].name);
                  return 0;
            }
      }
      if (jds.length == 0) {
            return 0;
      }
      jds.sort((a, b) => a - b);
      var sessions = 1;
      for (var i = 1; i < jds.length; i++) {
            if ((jds[i] - jds[i - 1]) * 24 > max_gap_hours) {
                  sessions++;
            }
      }
      return sessions;
}

// Auto local normalization. Use local normalization for a filter if its images are
// from several nights. Decision is made separately for each filter, see
// useLocalNormalization. Must be called before ImageIntegration.
// filtered_lights has light files for each filter.
resolveAutoLocalNormalization(filtered_lights)
{
      const max_gap_hours = 8;      // gap between images that starts a new night

      this.auto_ln_channels = [];
      if (this.global.get_flowchart_data || !this.isAutoLocalNormalizationCandidate()) {
            return;
      }
      var reason = this.autoLocalNormalizationSettingsReason();
      if (reason != null) {
            this.addAutoDecision("local normalization", "not used", reason);
            return;
      }
      var allfilesarr = filtered_lights.allfilesarr;
      for (var i = 0; i < allfilesarr.length; i++) {
            var files = allfilesarr[i].files;
            if (files.length == 0) {
                  continue;
            }
            // Integration name for the filter
            var name = allfilesarr[i].filter == 'C' ? 'RGB' : allfilesarr[i].filter;
            var sessions = this.countObservingSessions(files, max_gap_hours);
            if (sessions == 0) {
                  this.addAutoDecision("local normalization " + name, "not used", "DATE-OBS missing");
            } else if (sessions == 1) {
                  this.addAutoDecision("local normalization " + name, "not used", "images from one night");
            } else {
                  this.auto_ln_channels.push(name);
                  this.addAutoDecision("local normalization " + name, "used", "images from " + sessions + " nights");
            }
      }
}

// Check if local normalization is used in ImageIntegration for name
useLocalNormalization(name)
{
      if (name == 'LDD') {
            return false;
      }
      return this.par.local_normalization.val || this.auto_ln_channels.indexOf(name) != -1;
}

// Flowchart for Auto local normalization. Flowchart generated before processing has
// Auto local normalization operation before ImageIntegration. During processing
// it is renamed to LocalNormalization or removed. Called for each ImageIntegration.
autoLocalNormalizationFlowchart(name)
{
      if (name == 'LDD' || !this.isAutoLocalNormalizationCandidate() || this.autoLocalNormalizationSettingsReason() != null) {
            return;
      }
      if (this.global.get_flowchart_data) {
            var node = this.flowchart.flowchartOperation(this.autoLocalNormalizationName);
            this.engine_end_process(node);
      } else if (this.useLocalNormalization(name)) {
            this.flowchart.flowchartRenameOperations(this.autoLocalNormalizationName, "LocalNormalization", true);
      } else {
            this.flowchart.flowchartRemoveOperations(this.autoLocalNormalizationName, true);
      }
}

// V8 limitations for now
check_available_processes()
{
      if (this.global.debug) console.writeln("check_engine_processing");
      let P;
      if (this.par.use_starxterminator.val) {
            try {
                  P = new StarXTerminator;
            } catch (e) {
                  this.util.addWarningStatus("StarXTerminator not available");
                  this.global.unavailable_processes.push("StarXTerminator");
                  this.par.use_starxterminator.val = false;
            }
      }
      if (this.par.use_noisexterminator.val) {
            try {
                  P = new NoiseXTerminator;
            } catch (e) {
                  this.util.addWarningStatus("NoiseXTerminator not available");
                  this.global.unavailable_processes.push("NoiseXTerminator");
                  this.par.use_noisexterminator.val = false;
            }
      }
      if (this.par.use_blurxterminator.val) {
            try {
                  P = new BlurXTerminator;
            } catch (e) {
                  this.util.addWarningStatus("BlurXTerminator not available");
                  this.global.unavailable_processes.push("BlurXTerminator");
                  this.par.use_blurxterminator.val = false;
            }
      }
      if (this.par.use_starnet2.val) {
            try {
                  P = new StarNet2;
            } catch (e) {
                  this.util.addWarningStatus("StarNet2 not available");
                  this.global.unavailable_processes.push("StarNet2");
                  this.par.use_starnet2.val = false;
            }
      }
      if (this.par.use_deepsnr.val) {
            try {
                  P = new DeepSNR;
            } catch (e) {
                  this.util.addWarningStatus("DeepSNR not available");
                  this.global.unavailable_processes.push("DeepSNR");
                  this.par.use_deepsnr.val = false;
            }
      }
      if (this.par.use_mldenoise.val) {
            try {
                  P = new MLDenoise;
            } catch (e) {
                  this.util.addWarningStatus("MLDenoise not available");
                  this.global.unavailable_processes.push("MLDenoise");
                  this.par.use_mldenoise.val = false;
            }
            if (this.par.use_mldenoise.val) {
                  if (this.par.mldenoise_model_path.val == "" && !this.isMLModelSet(this.par.mldenoise_model_path, () => new MLDenoise)) {
                        this.util.throwFatalError("MLDenoise model file is not set. Set the model file in the Tools / MLDenoise section, " +
                                                  "or select it in the MLDenoise preferences (wrench icon). " +
                                                  "Using the preferences needs PixInsight 1.9.6 build 1725 or newer.");
                  }
            }
      }
      if (this.par.use_mlstarextraction.val) {
            try {
                  P = new MLStarExtraction;
            } catch (e) {
                  this.util.addWarningStatus("MLStarExtraction not available");
                  this.global.unavailable_processes.push("MLStarExtraction");
                  this.par.use_mlstarextraction.val = false;
            }
            if (this.par.use_mlstarextraction.val) {
                  if (this.par.mlstarextraction_model_path.val == "" && !this.isMLModelSet(this.par.mlstarextraction_model_path, () => new MLStarExtraction)) {
                        this.util.throwFatalError("MLStarExtraction model file is not set. Set the model file in the Tools / MLStarExtraction section, " +
                                                  "or select it in the MLStarExtraction preferences (wrench icon). " +
                                                  "Using the preferences needs PixInsight 1.9.6 build 1725 or newer.");
                  }
            }
      }
      // Resolve Auto after the checks so an unavailable tool is replaced with
      // the best available tool
      this.resolveAutoTools();
}

/***************************************************************************
 * 
 *    autointegrateProcessingEngine
 * 
 * Main processing for AutoIntegrate.
 * 
 * Parameters:
 * 
 *          parent
 *                parent dialog, or null
 * 
 *          auto_continue
 *                if true run autocontinue
 * 
 *          autocontinue_narrowband
 *                if true run autocontinue in narrowband mode
 * 
 * Globals used:
 * 
 *          this.global.lightFileNames
 *                Array if light file names
 * 
 *          this.global.biasFileNames
 *                Optional array if bias file names for calibrate.
 * 
 *          this.global.darkFileNames
 *                Optional array if dark file names for calibrate.
 * 
 *          this.global.flatFileNames
 *                Optional array if flat file names for calibrate.
 * 
 *          this.global.flatdarkFileNames
 *                Optional array if flat dark file names for calibrate.
 * 
 *          this.global.par.*
 *                Processing parameters.
 * 
 * Return value:
 * 
 *          null if processing was cancelled or failed.
 *          final image id if processing was successful.
 * 
 */
autointegrateProcessingEngine(parent, auto_continue, autocontinue_narrowband, txt)
{
       console.writeln("autointegrateProcessingEngine");
       console.writeln("gllobal.outputRootDir: " + this.global.outputRootDir);

       this.global.debug = this.par.debug.val;

       this.auto_decisions = [];
       this.auto_ln_channels = [];
       this.auto_spcc_decision = "color calibration";
       this.rgb_stars_auto_spcc_done = false;
       this.clearAutoSelected(this.par.use_spcc);
       this.clearAutoSelected(this.par.use_drizzle);

       this.get_local_copies_of_parameters();

       if (!this.check_engine_processing()) {
            return null;
       }

       if (!this.global.get_flowchart_data) {
            this.util.beginLog();
       }
       console.show();

      console.writeln("Start AutoIntegrate processing...");
      this.util.printMemoryStatus("Start processing");
      this.util.progressFileStart(txt);

       this.stepno = 1;
       this.global.imageanalysis_call_count = 0;

       if (this.par.fast_mode.val) {
            if (this.ppar.win_prefix == "")  {
                  this.ppar.win_prefix = "fast_";
            }
       }

      // Save file list locally. In case of this.par.fast_mode we make a new copy of the list
      this.lightFileNames = this.filterFilesForFastMode(this.global.lightFileNames, auto_continue, this.global.pages.LIGHTS);
      this.lightFileNames = this.limitLightFiles(this.lightFileNames, auto_continue);
      this.darkFileNames = this.filterFilesForFastMode(this.global.darkFileNames, auto_continue, this.global.pages.DARKS);
      this.biasFileNames = this.filterFilesForFastMode(this.global.biasFileNames, auto_continue, this.global.pages.BIAS);
      this.flatdarkFileNames = this.filterFilesForFastMode(this.global.flatdarkFileNames, auto_continue, this.global.pages.FLAT_DARKS);
      this.flatFileNames = this.filterFilesForFastMode(this.global.flatFileNames, auto_continue, this.global.pages.FLATS);

      this.flowchart.flowchartInit("AutoIntegrate");

       this.util.runGarbageCollection();
 
       this.global.is_processing = this.global.processing_state.processing;
       this.global.cancel_processing = false;
       this.global.flowchart_image = null;
 
       var LRGB_processed_HT_id = null;
       var RGB_processed_HT_id = null;
       var LRGB_Combined = null;
 
       this.util.executed_processes = [];
       this.is_rgb_files = false;
       this.is_narrowband_files = false;
       this.is_color_files = false;
       this.channels_extracted = false;
       this.luminance_id = null;
       this.red_id = null;
       this.green_id = null;
       this.blue_id = null;
       this.L_id = null;
       this.R_id = null;
       this.G_id = null;
       this.B_id = null;
       this.H_id = null;
       this.S_id = null;
       this.O_id = null;
       this.astrobin_info = null;
       this.iconized_debug_image_ids = [];
       this.iconized_image_ids = [];
       this.RGB_color_id = null;
       this.RGB_win_id = null;
       this.script_start_time = Date.now();
       this.setNewMaskWindow(null);
       this.star_mask_win = null;
       this.star_fix_mask_win = null;
       this.ssweight_set = false;
       this.crop_truncate_amount = null;
       this.crop_lowClipImageName = null;
       this.crop_lowClipImage_changed = false;
       this.autocontinue_prefix = "";
       this.medianFWHM = null;
       this.linear_fit_rerefence_id = null;
       this.imageSolver.solved_imageId = null;
       this.imageSolver.current_telescope_name = "";

       this.check_available_processes();
 
       this.RGB_stars_win = null;        // linear combined RGB/narrowband/OSC stars
       this.RGB_stars_win_HT = null;     // stretched/non-linear RGB stars win
       this.RGB_stars_channel_ids = [];  // linear RGB channel star image ids

       var starless_id = null;
       var RGB_stars_id = null;

       this.save_id_list = [];
 
       this.global.processed_channel_images = [];
       this.global.test_image_ids = [];
 
       this.luminance_crop_id = null;
       
       this.engineInit();
 
       this.global.processingDate = new Date;
       this.global.processing_steps = "";
       this.global.processing_errors = "";
       this.global.processing_warnings = "";
       this.util.addWarningStatus(this.batch_warning);     // ignored if null
       this.global.all_windows = [];
       this.global.iconPoint = null;
       this.H_in_R_channel = false;
       this.process_narrowband = autocontinue_narrowband;
       this.is_luminance_images = false;
 
       console.noteln("--------------------------------------");
       var processing_info = this.getProcessingInfo();
       for (var i = 0; i < processing_info.header.length; i++) {
            this.util.addProcessingStep(processing_info.header[i]);
       }
       for (var i = 0; i < processing_info.options.length; i++) {
            this.util.addProcessingStep(processing_info.options[i]);
       }
       if (this.global.user_selected_best_image != null) {
             this.util.addProcessingStep("User selected best image: " + this.global.user_selected_best_image);
       }
       for (var i = 0; i < this.global.user_selected_reference_image.length; i++) {
             this.util.addProcessingStep("User selected reference image for filter " + this.global.user_selected_reference_image[i][1] + 
             " : " + this.global.user_selected_reference_image[i][0]);
       }
       console.noteln("--------------------------------------");
       this.util.addProcessingStepAndStatusInfo("Start processing : " + txt);
       if (this.util.step_recorder != null) {
             // Options and other general information are not part of the first step
             this.util.step_recorder.recordClearPending();
       }
       console.writeln("auto_continue : " + auto_continue + ", autocontinue_narrowband : " + autocontinue_narrowband);
 
       if (this.gui) {
            this.gui.close_undo_images();
       }
 
       this.checkOptions();
 
      /********************************************************************
       * createChannelImages
       * 
       * Create images for each L, R, G and B channels, or Color image. 
       ********************************************************************/
       let create_channel_images_ret = this.createChannelImages(parent, auto_continue);
       if (create_channel_images_ret == this.retval.ERROR) {
             console.criticalln("Failed!");
             this.util.progressFileEnd("Processing failed");
             this.util.endLog();
             this.global.is_processing = this.global.processing_state.none;
             return null;
       }
 
       /********************************************************************
        * Crop information
        * 
        * Crop all channel support images (the *_map images) to an area
        * covered by all source images.
        ********************************************************************/
       if (!this.par.null_processing.val && 
           (create_channel_images_ret == this.retval.SUCCESS || 
            (this.par.cropinfo_only.val && create_channel_images_ret == this.retval.INCOMPLETE)))
       {
             /* If requested, we crop all channel support images (the *_map images)
              * to an area covered by all source images.
              */ 
             if (! auto_continue) {
                   if (this.par.crop_to_common_area.val || this.par.cropinfo_only.val) {
                         this.createCropInformation();
                   } else {
                         console.warningln("Images are not cropped to common area, borders may be of lower quality");
                   }
             } else  {
                   if (this.par.crop_to_common_area.val || this.par.cropinfo_only.val) {
                         this.createCropInformationAutoContinue();
                   } else {
                         console.writeln("Crop ignored in AutoContinue, use images as is (possibly already cropped)") ;
                   }
             }
       }
 
      /********************************************************************
       * Now we have integrated L (Gray) and R, G and B images, or 
       * just RGB image in case of color files.
       *
       * We keep integrated L and RGB images so it is
       * possible to continue manually if automatic
       * processing is not good enough.
       ********************************************************************/
 
       var do_enhancements = false;
       if (this.par.null_processing.val) {
             this.util.addProcessingStep("Null processing, skip to enhancements");
       } else if (this.par.calibrate_only.val || this.par.generate_masters_only.val) {
             this.preprocessed_images = this.global.start_images.CALIBRATE_ONLY;
       } else if (this.preprocessed_images == this.global.start_images.FINAL) {
            /********************************************************************
             * We have a final image, just run run possible enhancements steps
             ********************************************************************/
             do_enhancements = true;
             LRGB_processed_HT_id = this.final_win.mainView.id;
             this.guiUpdatePreviewId(LRGB_processed_HT_id);
       } else if (!this.par.image_weight_testing.val 
                  && !this.par.debayer_only.val 
                  && !this.par.binning_only.val
                  && !this.par.extract_channels_only.val
                  && !this.par.integrate_only.val 
                  && !this.par.cropinfo_only.val 
                  && this.preprocessed_images != this.global.start_images.FINAL) 
       {
            /********************************************************************
             * Process RGB image.
             ********************************************************************/
             do_enhancements = true;
             /* processRGB flag means we have channel images from LRGBHSO */
             var processRGB = !this.is_color_files && 
                              !this.par.monochrome_image.val &&
                              (this.preprocessed_images == this.global.start_images.NONE ||
                               this.preprocessed_images == this.global.start_images.L_R_G_B_GC ||
                               this.preprocessed_images == this.global.start_images.L_R_G_B);
             var RGBmapping = { combined: false, stretched: false, luminance_stretched: false, channel_noise_reduction: false, channels_from_mappings: "" };
 
             this.util.runGarbageCollection();

             if (this.is_color_files) {
                  if (this.par.GC_before_channel_combination.val) {
                        this.util.addCriticalStatus("Option <i>Gradient correction on channel images</i> is not supported for color images."); 
                  }
             }
 
             if (this.preprocessed_images == this.global.start_images.L_R_G_B_GC) {
                   this.mapGCchannels();
             }
             if (processRGB) {
                   /* Do possible channel mapping. After that we 
                    * have this.red_id, this.green_id and this.blue_id.
                    * We may also have this.luminance_id.
                    * We may have a mapped RGB image in case of
                    * narrowband/custom mapping where RGB is created in
                    * this.mapLRGBchannels -> customMapping.
                    */
                   this.mapLRGBchannels(RGBmapping);
                   if (!RGBmapping.combined) {
                         // We have not yet combined the RGB image
                         this.linearFitLRGBchannels();
                   }
             } else if (this.is_color_files && 
                        (this.preprocessed_images == this.global.start_images.NONE ||
                         this.preprocessed_images == this.global.start_images.RGB))
            {
                   this.mapColorImage("Integration_RGB", "Integration_RGB_map");
                   this.cropImageIf(this.RGB_win_id);
             }

             // After channel mapping we know if we process narrowband data
             this.resolveAutoSPCC();

             if (!this.is_color_files && this.is_luminance_images) {
                   /* Process and stretch L image from linear to non-linear.
                    * This need to be run early as we create a mask from
                    * L image.
                    */
                   this.flowchart.flowchartParentBegin("LRGB");
                   this.flowchart.flowchartChildBegin("L");

                   if (RGBmapping.luminance_stretched) {
                        this.LRGBEnsureMaskEx(this.luminance_id, true);
                   } else {
                        this.LRGBEnsureMask(null);
                   }
                   this.processLimage(RGBmapping);
                   
                   this.flowchart.flowchartChildEnd("L");
                   if (this.local_RGB_stars) {
                        // Maybe not a very good idea but running RGB stars
                        // creation here also for LRGB data
                        this.flowchart.flowchartChildBegin("RGB stars");

                        this.RGB_stars_win_HT = this.createRGBstars();

                        this.flowchart.flowchartChildEnd("RGB stars");
                   }
                   var flowchart_parent_begin = "RGB";
                   this.flowchart.flowchartChildBegin(flowchart_parent_begin);

             } else if (this.local_RGB_stars) {
                  // Create a separate stars image from RGB channels
                  this.flowchart.flowchartParentBegin("LRGB");
                  this.flowchart.flowchartChildBegin("RGB stars");

                  this.RGB_stars_win_HT = this.createRGBstars();

                  this.flowchart.flowchartChildEnd("RGB stars");
                  var flowchart_parent_begin = "Starless";
                  if (RGBmapping.channels_from_mappings != "") {
                        flowchart_parent_begin += RGBmapping.channels_from_mappings;
                  }
                  this.flowchart.flowchartChildBegin(flowchart_parent_begin);

             } else {
                  var flowchart_parent_begin = null;
             }

             if (processRGB && !RGBmapping.combined) {
                   this.combineRGBimage(RGB_processed_HT_id);
                   RGBmapping.combined = true;
             }
             if (this.RGB_stars_channel_ids.length > 0) {
                   this.RGB_stars_win = this.combineRGBStars(this.RGB_stars_channel_ids);
             }
 
             if (this.par.monochrome_image.val) {
                   console.writeln("Monochrome image, rename windows")
                   LRGB_processed_HT_id = this.util.windowRename(this.L_processed_HT_win.mainView.id, this.ppar.win_prefix + "AutoMono");
                   this.guiUpdatePreviewId(LRGB_processed_HT_id);
                   if (flowchart_parent_begin) {
                        this.flowchart.flowchartChildEnd(flowchart_parent_begin);
                        this.flowchart.flowchartParentEnd("LRGB");
                   }
 
             } else if (!this.par.channelcombination_only.val) {
 
                   /* Process and stretch RGB image from linear to non-linear.
                    */
                   RGB_processed_HT_id = this.processRGBimage(RGBmapping);

                   if (flowchart_parent_begin) {
                        this.flowchart.flowchartChildEnd(flowchart_parent_begin);
                        this.flowchart.flowchartParentEnd("LRGB");
                   }
       
                   if (this.is_color_files || !this.is_luminance_images) {
                         /* Keep RGB_processed_HT_id separate from LRGB_processed_HT_id which
                          * will be the final result file.
                          */
                         console.writeln("Color file or no luminance, make a copy of " + RGB_processed_HT_id);
                         LRGB_processed_HT_id = "copy_" + RGB_processed_HT_id;
                         this.util.copyWindow(
                               ImageWindow.windowById(RGB_processed_HT_id), 
                               LRGB_processed_HT_id);
                   } else {
                         /* LRGB files. Combine L and RGB images.
                         */
                         LRGB_processed_HT_id = this.runLRGBCombination(
                                                      RGB_processed_HT_id,
                                                      this.L_processed_HT_id);
                         LRGB_Combined = LRGB_processed_HT_id;
                         this.util.copyWindow(
                               ImageWindow.windowById(LRGB_processed_HT_id), 
                               "copy_" + LRGB_processed_HT_id);
                         LRGB_processed_HT_id = "copy_" + LRGB_processed_HT_id;
                   }
                   if (this.RGB_stars_win_HT != null) {
                         RGB_stars_id = this.RGB_stars_win_HT.mainView.id;
                   }
             
                   /* Optional ACDNR noise reduction for RGB. Used mostly to reduce black
                    * spots left from previous noise reduction.
                    */
                   this.runACDNRReduceNoise(ImageWindow.windowById(LRGB_processed_HT_id), this.mask_win);
 
                   /* Optional color noise reduction for RGB.
                    */
                   if (this.par.use_color_noise_reduction.val) {
                         this.runColorReduceNoise(ImageWindow.windowById(LRGB_processed_HT_id));
                   }
 
                   if (RGB_stars_id != null && !this.par.skip_star_noise_reduction.val) {
                         this.starReduceNoise(ImageWindow.windowById(RGB_stars_id));
                   }
 
                   if (!this.process_narrowband && !this.par.use_RGBNB_Mapping.val  && !this.par.skip_SCNR.val && !this.par.comet_align.val) {
                         /* Remove green cast, run SCNR
                          */
                         this.runSCNR(ImageWindow.windowById(LRGB_processed_HT_id), false);
                   }
                   if (RGB_stars_id != null) {
                        if ((!this.process_narrowband || this.local_RGB_stars) && !this.par.use_RGBNB_Mapping.val  && !this.par.skip_SCNR.val && !this.par.comet_align.val) {
                              this.runSCNR(ImageWindow.windowById(RGB_stars_id), false);
                        }
                  }
           
                   /* Sharpen image, use mask to sharpen mostly the light parts of image.
                   */
                   if (this.par.skip_sharpening.val) {
                         console.writeln("No sharpening on " + LRGB_processed_HT_id);
                   } else if (this.par.use_blurxterminator.val) {
                        /* We have already applied BlurXTerminator on linear image. */
                  } else {
                         this.runMultiscaleLinearTransformSharpen(
                               ImageWindow.windowById(LRGB_processed_HT_id),
                               this.mask_win);
                         if (RGB_stars_id != null) {
                               this.runMultiscaleLinearTransformSharpen(
                                     ImageWindow.windowById(RGB_stars_id),
                                     null);
                         }
                   }
 
                  if (!this.par.use_RGBNB_Mapping.val) {
                        /* Color calibration on RGB
                         */
                        this.runColorCalibration(ImageWindow.windowById(LRGB_processed_HT_id), 'nonlinear');
                        if (RGB_stars_id != null
                            && !(this.rgb_stars_auto_spcc_done && this.par.color_calibration_time.val == 'auto'))
                        {
                              // Stars image color calibrated with Auto SPCC is not color calibrated
                              // again, like images using SPCC
                              this.runColorCalibration(ImageWindow.windowById(RGB_stars_id), 'nonlinear');
                        }
                  } 

                  if (this.par.use_RGBHa_Mapping.val) {
                        this.RGBHa_mapping(LRGB_processed_HT_id);
                  }

                   /* Rename some windows. Need to be done before iconize.
                   */
                   if (!this.is_color_files && this.is_luminance_images) {
                         /* LRGB files */
                         if (this.par.RRGB_image.val) {
                               LRGB_processed_HT_id = this.util.windowRename(LRGB_processed_HT_id, this.ppar.win_prefix + "AutoRRGB");
                         } else {
                               LRGB_processed_HT_id = this.util.windowRename(LRGB_processed_HT_id, this.ppar.win_prefix + "AutoLRGB");
                         }
                   } else {
                         /* Color or narrowband or RGB files */
                         LRGB_processed_HT_id = this.util.windowRename(LRGB_processed_HT_id, this.ppar.win_prefix + "AutoRGB");
                   }
                   this.guiUpdatePreviewId(LRGB_processed_HT_id);
                   this.setIntegrationInfoKeywords(LRGB_processed_HT_id);
             } else {
                   if (flowchart_parent_begin) {
                        this.flowchart.flowchartChildEnd(flowchart_parent_begin);
                        this.flowchart.flowchartParentEnd("LRGB");
                   }
            }
             if (RGB_stars_id != null) {
                   console.writeln("Stars image is " + RGB_stars_id);
                   this.setFinalImageKeyword(ImageWindow.windowById(RGB_stars_id));
                   RGB_stars_id = this.util.windowRename(RGB_stars_id, LRGB_processed_HT_id + "_stars");
       
                   starless_id = LRGB_processed_HT_id + "_starless";
                   console.writeln("Rename " + LRGB_processed_HT_id + " as " + starless_id);
                   this.util.windowRename(LRGB_processed_HT_id, starless_id);
                   var new_image = this.combineStarsAndStarless(
                                     this.par.stars_combine.val,
                                     starless_id, 
                                     RGB_stars_id);
                   // restore original final image name
                   console.writeln("Rename " + new_image + " as " + LRGB_processed_HT_id);
                   this.util.windowRename(new_image, LRGB_processed_HT_id);
                   ImageWindow.windowById(LRGB_processed_HT_id).show();
       
                   this.setFinalImageKeyword(ImageWindow.windowById(starless_id));
       
                   this.saveProcessedWindow(RGB_stars_id);
                   this.saveProcessedWindow(starless_id);

                   this.guiUpdatePreviewId(LRGB_processed_HT_id);
             }
             if (this.par.save_stretched_starless_channel_images.val) {
                  this.createStarsImageFromFinalImage(LRGB_processed_HT_id);
             }
       }
 
       console.writeln("Basic processing completed");
       if (this.util.step_recorder != null) {
             this.util.step_recorder.recordFinalThumbnail(LRGB_processed_HT_id);
       }
       this.flowchart.flowchartDone();

       this.save_images_in_save_id_list();
 
       if (do_enhancements && (this.util.is_enhancements_option() || this.util.is_narrowband_option())) {
             this.enhancements.enhancementsProcessing(parent, LRGB_processed_HT_id, false);
       }
 
       this.util.ensureDialogFilePath("processed files");
 
       if (this.global.substack_number > 0) {
            console.writeln("Substack number " + this.global.substack_number);
            /* Rename image based on substack number. */
            let numstr = this.global.substack_number.toString();
            while (numstr.length < 3) {
                  numstr = "0" + numstr;
            }
            let stackname = this.util.ensure_win_prefix("Stack_" + numstr + "_" + this.RGB_color_id);
            this.util.addProcessingStep("Substack mode, rename " + this.RGB_color_id + " to " + stackname);
            this.RGB_color_id = this.util.windowRenameKeepifEx(this.RGB_color_id, stackname, true, true);
            this.saveProcessedWindow(this.RGB_color_id);          /* Final renamed substack integrated image. */
       }
       if (this.crop_lowClipImage_changed) {
             this.saveProcessedWindow(this.crop_lowClipImageName);  /* AutoCropInfo */
       }
       if (this.preprocessed_images < this.global.start_images.L_R_G_B_GC) {
             // We have generated integrated images, save them
             console.writeln("Save processed windows");
             this.saveProcessedWindow(this.L_id);                    /* Integration_L */
             this.saveProcessedWindow(this.R_id);                    /* Integration_R */
             this.saveProcessedWindow(this.G_id);                    /* Integration_G */
             this.saveProcessedWindow(this.B_id);                    /* Integration_B */
             this.saveProcessedWindow(this.H_id);                    /* Integration_H */
             this.saveProcessedWindow(this.S_id);                    /* Integration_S */
             this.saveProcessedWindow(this.O_id);                    /* Integration_O */
             this.saveProcessedWindow(this.RGB_color_id);            /* Integration_RGB */
             if (this.luminance_crop_id != null) {
                   this.saveProcessedWindow(this.luminance_crop_id); /* Integration_L_crop */
             }
       }
       if (this.preprocessed_images <= this.global.start_images.L_R_G_B_GC && this.RGB_win_id != null && !this.RGB_win_id.endsWith("_map")) {
             // We have generated RGB image, save it
             console.writeln("Save generated RGB image");
             this.saveProcessedWindow(this.RGB_win_id);              /* Integration_RGB_combined */
       }
       if (this.preprocessed_images < this.global.start_images.RGB_HT) {
             // Save stretched L and RGB images. They can be combined manually, or AutoContinue
             // can start from them when renamed to L_HT and RGB_HT. If the RGB image was already
             // stretched before, it is the processed image and it is not saved again.
             if (LRGB_Combined != null) {
                   console.writeln("Save stretched L image");
                   this.saveProcessedWindow(this.L_processed_HT_id);       /* Integration_L_HT */
             }
             if (RGB_processed_HT_id != null && RGB_processed_HT_id != this.RGB_processed_id) {
                   console.writeln("Save stretched RGB image");
                   this.saveProcessedWindow(RGB_processed_HT_id);          /* Integration_RGB_HT */
             }
       }
       if (this.preprocessed_images < this.global.start_images.FINAL && LRGB_processed_HT_id != null) {
             console.writeln("Save final image");
             // set final image keyword so it easy to save all file e.g. as 16 bit TIFF
             this.setFinalImageKeyword(ImageWindow.windowById(LRGB_processed_HT_id));
             // save processing options
             this.saveProcessingHistoryToImage(ImageWindow.windowById(LRGB_processed_HT_id));
             // We have generated final image, save it
             this.global.run_results.final_image_file = this.saveProcessedWindow(LRGB_processed_HT_id);  /* Final image. */
             if (this.global.get_flowchart_data) {
                  this.util.closeOneWindowById(LRGB_processed_HT_id);
             }
             var iconize_final_image = true;
       } else {
            var iconize_final_image = false;
      }
 
       /* All done, do cleanup on windows on screen 
        */
       this.util.addProcessingStepAndStatusInfo("Engine processing completed");
 
       this.util.closeTempWindows();
       if (!this.par.calibrate_only.val && !this.par.generate_masters_only.val) {
             this.util.closeAllWindowsFromArray(this.global.calibrate_windows);
       }
 
       this.endProcessingIconizeAndKeywordif(this.L_id);                  /* Integration_L */
       this.endProcessingIconizeAndKeywordif(this.R_id);                  /* Integration_R */
       this.endProcessingIconizeAndKeywordif(this.G_id);                  /* Integration_G */
       this.endProcessingIconizeAndKeywordif(this.B_id);                  /* Integration_B */
       this.endProcessingIconizeAndKeywordif(this.H_id);                  /* Integration_H */
       this.endProcessingIconizeAndKeywordif(this.S_id);                  /* Integration_S */
       this.endProcessingIconizeAndKeywordif(this.O_id);                  /* Integration_O */
       this.endProcessingIconizeAndKeywordif(this.RGB_color_id);          /* Integration_RGB */
       if (this.crop_lowClipImageName != null) {
             /* Crop info is kept with integrated images since it is needed in AutoContinue. */
             if (this.keepOnlyFinalImagesAtEnd()) {
                   this.util.closeOneWindowById(this.crop_lowClipImageName);   /* AutoCropInfo */
             } else {
                   this.util.windowIconizeif(this.crop_lowClipImageName);      /* AutoCropInfo */
             }
       }
       if (this.closeInfoWindowsAtEnd()) {
             this.util.closeOneWindowById(this.util.ensure_win_prefix("AutoBackgroundModel"));
       }
       if (this.RGB_win_id != null && this.RGB_win_id.endsWith("_map")) {
            // close map window
            this.util.closeOneWindowById(this.RGB_win_id);
            this.RGB_win_id = null;
       } else {
            this.endProcessingIconizeAndKeywordif(this.RGB_win_id);       /* Integration_RGB_combined */
       }
       this.endProcessingIconizeAndKeywordif(this.luminance_crop_id);     /* Integration_L_crop */

       // Linear Integration_RGB_stars may already be closed by closeTempWindows, then mainView is null
       if (this.RGB_stars_win != null && !this.RGB_stars_win.isNull && this.RGB_stars_win.mainView != null) {
             this.endProcessingIconizeAndKeywordif(this.RGB_stars_win.mainView.id); /* Integration_RGB_stars (linear) */
       }
       if (this.RGB_stars_win_HT != null && !this.RGB_stars_win_HT.isNull && this.RGB_stars_win_HT.mainView != null) {
             this.setFinalImageKeyword(ImageWindow.windowById(this.RGB_stars_win_HT.mainView.id));   /* Integration_RGB_stars (non-linear) */
       }

      var start_timer = this.util.startTimer();
       for (var i = 0; i < this.iconized_debug_image_ids.length; i++) {
            if (this.par.debug.val) {
                  this.endProcessingIconizeAndKeywordif(this.iconized_debug_image_ids[i]);
            } else {
                  this.util.closeOneWindowById(this.iconized_debug_image_ids[i]);
            }
      }
      this.util.stopTimer(start_timer, "iconized_debug_image_ids");

      for (var i = 0; i < this.iconized_image_ids.length; i++) {
            this.endProcessingIconizeAndKeywordif(this.iconized_image_ids[i]);
      }
      for (var i = 0; i < this.global.test_image_ids.length; i++) {
            this.endProcessingIconizeAndKeywordif(this.global.test_image_ids[i]);
      }

       for (var i = 0; i < this.global.processed_channel_images.length; i++) {
             this.endProcessingIconizeAndKeywordif(this.global.processed_channel_images[i]);
       }

       this.endProcessingIconizeAndKeywordif(this.L_processed_id);
       this.endProcessingIconizeAndKeywordif(this.RGB_processed_id);

       this.util.closeAllWindowsFromArray(this.RGB_stars_channel_ids);

       this.endProcessingIconizeAndKeywordif(RGB_processed_HT_id);
       this.endProcessingIconizeAndKeywordif(this.L_processed_HT_id);
       this.endProcessingIconizeAndKeywordif(LRGB_Combined);              /* LRGB Combined image */
       this.setNewMaskWindow(null);                                       /* AutoMask window is always closed */
       this.endProcessingIconizeAndKeywordif(this.star_mask_win_id);      /* AutoStarMask or star_mask window */
       this.endProcessingIconizeAndKeywordif(this.star_fix_mask_win_id);  /* AutoStarFixMask or star_fix_mask window */

       if (iconize_final_image) {
            this.util.windowIconizeif(LRGB_processed_HT_id, true);
       }
       if (RGB_stars_id != null) {
            this.util.windowIconizeif(RGB_stars_id, true);
       }
       if (starless_id != null) {
            this.util.windowIconizeif(starless_id, true);
       }

       if (this.par.batch_mode.val) {
             /* Rename image based on first file directory name. 
              * First check possible device in Windows (like c:)
              */
             var start_timer = this.util.startTimer();
             var fname = this.lightFileNames[0];
             console.writeln("Batch mode, get directory from file " + fname);
             var ss = fname.split(':');
             if (ss.length > 1) {
                   fname = ss[ss.length-1];
             }
             /* Then check Windows path separator \ */
             ss = fname.split('\\');
             if (ss.length > 1) {
                   fname = ss[ss.length-2];
             }
             /* Then check Unix path separator / */
             ss = fname.split('/');
             if (ss.length > 1) {
                   fname = ss[ss.length-2];
             }
             if (!isNaN(Number(fname.substring(0, 1)))) {
                   // We have number which is not valid
                   fname = 'P' + fname;
             }
             fname = this.util.ensure_win_prefix(fname);
             this.util.addProcessingStep("Batch mode, rename " + LRGB_processed_HT_id + " to " + fname);
             LRGB_processed_HT_id = this.util.windowRenameKeepifEx(LRGB_processed_HT_id, fname, true, true);
             this.saveProcessedWindow(LRGB_processed_HT_id);          /* Final renamed batch image. */
             this.util.stopTimer(start_timer, "batch_mode_rename");
      }
      console.flush();
      this.util.runGarbageCollection();

      this.writeAstrobinInfo();
      console.flush();
 
       if (this.preprocessed_images == this.global.start_images.NONE
           && !this.par.image_weight_testing.val
           && !this.par.calibrate_only.val
           && !this.par.generate_masters_only.val
           && !this.par.binning_only.val
           && !this.par.debayer_only.val
           && !this.par.extract_channels_only.val
           && !this.par.null_processing.val)
       {
             /* Output some info of files.
             */
             var start_timer = this.util.startTimer();
             this.util.addProcessingStep("* All data files *");
             this.util.addProcessingStep(this.alignedFiles.length + " files accepted");
             this.util.addProcessingStep("best_ssweight="+this.global.best_ssweight);
             this.util.addProcessingStep("best_image="+this.global.best_image);
             var totalexptime = this.getTotalExptime([ this.L_images.exptime, this.R_images.exptime, this.G_images.exptime,
                                                       this.B_images.exptime, this.H_images.exptime, this.S_images.exptime,
                                                       this.O_images.exptime, this.C_images.exptime ]);
             this.util.addProcessingStep("total exptime="+totalexptime);
             
             console.writeln("");
 
             if (!this.is_color_files) {
                   /* LRGB files */
                   if (this.is_luminance_images) {
                         this.printImageInfo(this.L_images, "L");
                   }
 
                   if (!this.par.monochrome_image.val) {
                         this.printImageInfo(this.R_images, "R");
                         this.printImageInfo(this.G_images, "G");
                         this.printImageInfo(this.B_images, "B");
                         this.printImageInfo(this.H_images, "H");
                         this.printImageInfo(this.S_images, "S");
                         this.printImageInfo(this.O_images, "O");
                   }
             } else {
                   /* Color files */
                   this.printImageInfo(this.C_images, "Color");
             }
             var full_run = true;
             console.flush();
             this.util.stopTimer(start_timer, "Output info of files");         
       } else {
             var full_run = false;
       }
       var end_time = Date.now();
       this.util.printMemoryStatus("End processing");
       console.noteln("======================================");
       this.util.addProcessingStepAndStatusInfo("Script completed, time "+(end_time-this.script_start_time)/1000+" sec");
       console.noteln("======================================");
       console.flush();


       console.writeln("--------------------------------------");
       if (this.global.flowchartData != null) {
            // Print flowchart
            var start_timer = this.util.startTimer();
            this.flowchart.flowchartPrint(this.global.flowchartData);
            if (this.global.testmode) {
                  this.flowchart.flowchartPrint(this.global.flowchartData, true);
            }
            if (this.par.flowchart_saveimage.val && this.global.flowchart_image != null && this.gui) {
                  // Save this.flowchart image
                  var flowchart_imagename = this.util.ensure_win_prefix("AutoIntegrateFlowchart");
                  var bitmap = this.global.flowchart_image.render();
                  var flowchart_win = this.util.createWindowFromBitmap(bitmap, flowchart_imagename);
                  this.saveProcessedWindow(flowchart_win.mainView.id, null, ".jpg");
                  this.util.closeOneWindow(flowchart_win);
                  bitmap.clear();
                  this.global.flowchart_image = null;
            }
            if (this.par.flowchart_savehtml.val && !this.global.get_flowchart_data) {
                  this.saveFlowchartReport();
            }
            console.flush();
            this.util.stopTimer(start_timer, "Print flowchart");
       }
 
       if (this.preprocessed_images != this.global.start_images.FINAL
           && this.par.autosave_setup.val 
           && full_run
           && create_channel_images_ret == this.retval.SUCCESS
           && !this.global.get_flowchart_data)
       {
            var start_timer = this.util.startTimer();
             let json_file = "AutosaveSetup.json";
             if (this.par.win_prefix_to_log_files.val) {
                   json_file = this.util.ensure_win_prefix(json_file);
             }
             this.util.saveJsonFileEx(parent, true, json_file);
             console.flush();
             this.util.stopTimer(start_timer, "Save autosave setup");
       }
       if (this.alignedFiles != null) {
            var start_timer = this.util.startTimer();
            console.writeln("--------------------------------------");
            console.noteln("Aligned files:");
            for (var i = 0; i < this.alignedFiles.length; i++) {
                  console.writeln(this.alignedFiles[i]);
            }
            console.flush();
            this.util.stopTimer(start_timer, "Print aligned files");
      }

       console.writeln("--------------------------------------");
       console.noteln("Processing steps:");
       console.writeln(this.global.processing_steps);
       console.writeln("--------------------------------------");
       var processingOptions = this.getChangedProcessingOptions();
       if (processingOptions.length > 0) {
            var start_timer = this.util.startTimer();
             console.writeln("Processing options:");
             for (var i = 0; i < processingOptions.length; i++) {
                   console.writeln(processingOptions[i][0] + " " + processingOptions[i][1]);
             }
            console.flush();
            this.util.stopTimer(start_timer, "Print processing options");
       } else {
             this.util.addProcessingStep("Default processing options were used");
 
       }
       console.writeln("--------------------------------------");
       if (this.auto_decisions.length > 0) {
            console.noteln("Auto decisions:");
            for (var i = 0; i < this.auto_decisions.length; i++) {
                  console.writeln(this.autoDecisionText(this.auto_decisions[i]));
            }
            console.writeln("--------------------------------------");
       }
       if (this.global.processing_warnings.length > 0) {
            var start_timer = this.util.startTimer();
            console.warningln("Processing warnings:");
            console.warningln(this.global.processing_warnings);
            console.writeln("");
            console.flush();
            this.util.stopTimer(start_timer, "Print processing warnings");
       }
       if (this.global.processing_errors.length > 0) {
            var start_timer = this.util.startTimer();
            console.criticalln("Processing errors:");
            console.criticalln(this.global.processing_errors);
            console.flush();
            this.util.stopTimer(start_timer, "Print processing errors");
       }

       this.imageSolver.solved_imageId = null;
       this.imageSolver.current_telescope_name = "";
       this.clearAutoSelected(this.par.use_spcc);
       this.clearAutoSelected(this.par.use_drizzle);

       this.lightFileNames = null;
       this.darkFileNames = null;
       this.biasFileNames = null;
       this.flatdarkFileNames = null;
       this.flatFileNames = null;
 
       this.util.runGarbageCollection();
 
       if (this.global.debug) console.writeln("global.testmode " + this.global.testmode);
       if (this.global.testmode || this.global.debug) {
            var start_timer = this.util.startTimer();
            this.global.testmode_log += "\n" + this.global.processing_steps;
            this.writeTestmodeLog(this.global.testmode_log, "TestMode.log");
            this.global.testmode_log = "";
            this.util.stopTimer(start_timer, "Write testmode log");
       }

       console.noteln("Engine processing completed.");
       console.flush();

       if (!this.global.get_flowchart_data && this.preprocessed_images != this.global.start_images.FINAL) {
            var start_timer = this.util.startTimer();
            this.writeProcessingStepsAndEndLog(this.alignedFiles, auto_continue, null, false);
            console.noteln("Console output is written into file " + this.logfname);
            console.flush();
            this.util.stopTimer(start_timer, "Write processing steps and end log");
      }

      if (this.util.executed_processes.length > 0) {
            console.flush();
            if (this.par.create_process_icons.val) {
                  var start_timer = this.util.startTimer();
                  let filename = this.util.ensure_win_prefix("ExecutedProcesses.xpsm");
                  console.writeln("Write executed processes as process icons");
                  this.util.writeExecutedProcessesToXPSM(this.util.ensurePathEndSlash(this.global.outputRootDir) + filename);
                  this.util.stopTimer(start_timer, "Write executed processes as process icons");
            }
            if (this.par.create_executed_processes_js.val || this.global.debug) {
                  var start_timer = this.util.startTimer();
                  let filename = this.util.ensure_win_prefix("ExecutedProcesses.js");
                  console.writeln("Write executed processes as JavaScript file");
                  this.util.writeExecutedProcessesToScript(this.util.ensurePathEndSlash(this.global.outputRootDir) + filename);
                  this.util.stopTimer(start_timer, "Write executed processes as JavaScript file");
            }
      }
      this.util.progressFileEnd("Processing completed");
      this.global.is_processing = this.global.processing_state.none;

      console.flush();

       return LRGB_processed_HT_id; // end: autointegrateProcessingEngine
}
 
printProcessValues(obj, txt = "")
{
      if (this.par.print_process_values.val 
          && !this.global.get_flowchart_data
          && this.global.is_processing != this.global.processing_state.none)
      {
            if (this.global.debug) console.writeln("printProcessValues");
            console.writeln(obj.toSource());
      }
}

saveProcessValues(obj, txt = "", imageId = null)
{
      if (this.global.debug) console.writeln("saveProcessValues");
      this.util.addExecutedProcess(obj, txt, imageId);
}

printAndSaveProcessValues(obj, txt = "", imageId = null)
{
      if (this.global.debug) console.writeln("printAndSaveProcessValues");
      this.printProcessValues(obj, txt);
      this.saveProcessValues(obj, txt, imageId);
}

printProcessDefaultValues(name, obj)
{
      console.writeln("Default values for " + name);
      console.writeln(obj.toSource());
}


getProcessDefaultValues()
{
      this.util.beginLog();

      this.global.write_processing_log_file = true;
      console.writeln("PixInsight process default values");
      console.writeln("PixInsight version " + this.global.pixinsight_version_str);

      this.printProcessDefaultValues("new ChannelExtraction", new ChannelExtraction);
      this.printProcessDefaultValues("new ImageIntegration", new ImageIntegration);
      this.printProcessDefaultValues("new Superbias", new Superbias);
      this.printProcessDefaultValues("new ImageCalibration", new ImageCalibration);
      this.printProcessDefaultValues("new IntegerResample", new IntegerResample);
      this.printProcessDefaultValues("new CosmeticCorrection", new CosmeticCorrection);
      this.printProcessDefaultValues("new ImageAnalysis", new ImageAnalysis);
      this.printProcessDefaultValues("new PixelMath", new PixelMath);
      if (this.par.use_starnet2.val) {
            try {
                  this.printProcessDefaultValues("new StarNet2", new StarNet2);
            } catch (e) {
                  console.criticalln("StarNet2 not available");
            }
      }
      this.printProcessDefaultValues("new StarAlignment", new StarAlignment);
      this.printProcessDefaultValues("new LocalNormalization", new LocalNormalization);
      this.printProcessDefaultValues("new LinearFit", new LinearFit);
      this.printProcessDefaultValues("new DrizzleIntegration", new DrizzleIntegration);
      this.printProcessDefaultValues("new AutomaticBackgroundExtractor", new AutomaticBackgroundExtractor);
      this.printProcessDefaultValues("new DynamicBackgroundExtraction", new DynamicBackgroundExtraction);
      this.printProcessDefaultValues("new ScreenTransferFunction", new ScreenTransferFunction);
      this.printProcessDefaultValues("new HistogramTransformation", new HistogramTransformation);
      this.printProcessDefaultValues("new MaskedStretch", new MaskedStretch);
      this.printProcessDefaultValues("new ACDNR", new ACDNR);
      this.printProcessDefaultValues("new MultiscaleLinearTransform", new MultiscaleLinearTransform);
      this.printProcessDefaultValues("new TGVDenoise", new TGVDenoise);
      this.printProcessDefaultValues("new BackgroundNeutralization", new BackgroundNeutralization);
      this.printProcessDefaultValues("new ColorCalibration", new ColorCalibration);
      this.printProcessDefaultValues("new ColorSaturation", new ColorSaturation);
      this.printProcessDefaultValues("new CurvesTransformation", new CurvesTransformation);
      this.printProcessDefaultValues("new LRGBCombination", new LRGBCombination);
      this.printProcessDefaultValues("new SCNR", new SCNR);
      this.printProcessDefaultValues("new Debayer", new Debayer);
      this.printProcessDefaultValues("new ChannelCombination", new ChannelCombination);
      this.printProcessDefaultValues("new ChannelExtraction", new ChannelExtraction);
      this.printProcessDefaultValues("new Invert", new Invert);
      this.printProcessDefaultValues("new StarMask", new StarMask);
      this.printProcessDefaultValues("new HDRMultiscaleTransform", new HDRMultiscaleTransform);
      this.printProcessDefaultValues("new LocalHistogramEqualization", new LocalHistogramEqualization);
      if (this.isLocalContrastTransformationAvailable()) {
            this.printProcessDefaultValues("new LocalContrastTransformation", new LocalContrastTransformation);
      }
      this.printProcessDefaultValues("new MorphologicalTransformation", new MorphologicalTransformation);
      this.printProcessDefaultValues("new ArcsinhStretch", new ArcsinhStretch);
      try {
            this.printProcessDefaultValues("new StarXTerminator", new StarXTerminator);
      } catch (e) {
            console.criticalln("StarXTerminator not available");
      }
      try {
            this.printProcessDefaultValues("new NoiseXTerminator", new NoiseXTerminator);
      } catch (e) {
            console.criticalln("NoiseXTerminator not available");
      }
      try {
            this.printProcessDefaultValues("new MLDenoise", new MLDenoise);
      } catch (e) {
            console.criticalln("MLDenoise not available");
      }
      try {
            this.printProcessDefaultValues("new MLStarExtraction", new MLStarExtraction);
      } catch (e) {
            console.criticalln("MLStarExtraction not available");
      }
      try {
            this.printProcessDefaultValues("new BlurXTerminator", new BlurXTerminator);
      } catch (e) {
            console.criticalln("BlurXTerminator not available");
      }
      this.printProcessDefaultValues("new SpectrophotometricColorCalibration", new SpectrophotometricColorCalibration);
      this.printProcessDefaultValues("new GradientCorrection", new GradientCorrection);
      this.printProcessDefaultValues("new FastIntegration", new FastIntegration);
      this.printProcessDefaultValues("new SpectrophotometricFluxCalibration", new SpectrophotometricFluxCalibration);
      this.printProcessDefaultValues("new MultiscaleGradientCorrection", new MultiscaleGradientCorrection);
      try {
            this.printProcessDefaultValues("new MultiscaleAdaptiveStretch", new MultiscaleAdaptiveStretch);
      } catch (e) {
            console.criticalln("MultiscaleAdaptiveStretch not available");
      }

      this.writeProcessingStepsAndEndLog(null, false, "AutoProcessDefaults_" + this.global.pixinsight_version_str, false);
}

/* Interface functions.

// Setup
this.setGUI = setGUI;

// Main interface functions
this.autointegrateProcessingEngine = autointegrateProcessingEngine;
this.autointegrateNarrowbandPaletteBatch = autointegrateNarrowbandPaletteBatch;
this.enhancementsProcessingEngine = this.enhancementsProcessingEngine;

// Utility processing functions
this.imageAnalysisMeasure = imageAnalysisMeasure;
this.getFilterValues = getFilterValues;
this.getMetricsFilteredOut = getMetricsFilteredOut;
this.measurementTextForFilename = measurementTextForFilename;

this.autoStretch = autoStretch;
this.imageIsLinear = imageIsLinear;
this.targetTypeToStretching = targetTypeToStretching;

this.openImageFiles = openImageFiles;
this.openDirectoryFiles = openDirectoryFiles;
this.getFilterFiles = getFilterFiles;
this.getFilterHigh = getFilterHigh;
this.getImagetypFiles = getImagetypFiles;
this.getExptimeFromFile = (filePath) => this.calibrate.getExptimeFromFile(filePath);
this.runResample = runResample;

this.writeProcessingStepsAndEndLog = writeProcessingStepsAndEndLog;
this.getProcessDefaultValues = getProcessDefaultValues;
this.getChangedProcessingOptions = getChangedProcessingOptions;
this.autocontinueHasNarrowband = autocontinueHasNarrowband;

this.testRGBNBmapping = testRGBNBmapping;
this.testRGBHaMapping = testRGBHaMapping;

 */

}  /* AutoIntegrateEngine*/

#endif  /* AUTOINTEGRATEENGINE_JS */
