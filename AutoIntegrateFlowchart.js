/*

    AutoIntegrate Flowchart functions.

    Sections
    - Draw flowchart Preview Image
    - Collect flowchart data from processing engine
    - Record processing details to flowchart nodes
    - Record enhancements
    - Record small images

*/

#ifndef AUTOINTEGRATEFLOWCHART_JS
#define AUTOINTEGRATEFLOWCHART_JS

class AutoIntegrateFlowchart
{

constructor(global, util) {
      this.global = global;
      this.util = util;

      this.gui = null;

      this.par = this.global.par;
      this.ppar = this.global.ppar;

      // Globals for section: Collect flowchart data from processing engine

      this.flowchart_active = false;
      this.flowchartCurrent = null;
      this.flowchartStack = [];
      this.flowchartOperationList = [];
      this.flowchart_operation_level = 0;
      this.flowchart_has_plan = false;    // flowchart generated before processing is used
      this.flowchart_not_run = [];        // planned operations that were skipped
      this.flowchart_unplanned = [];      // operations not in the generated flowchart
      this.flowchart_auto_added = [];     // operations added by Auto decisions during processing
      this.flowchart_stopped = false;     // processing stopped to an error or it was canceled
      this.flowchart_canceled = false;
      this.flowchart_stop_time = null;

      // Globals for section: Record processing details to flowchart nodes

      this.flowchartOpenNodes = [];             // steps that are currently running, innermost last
      this.flowchart_pending_log = [];          // texts and actions that are added to the next step
      this.flowchart_pending_actions = [];
      this.flowchart_process_defaults = {};     // process default values by process id
      this.util.step_recorder = this;

      // Globals for section: Record enhancements

      this.flowchartEnhancements = null;        // enhancements that are currently run
      this.flowchart_enhancements_run_id = null;
      this.flowchart_last_enhancements = null;
      this.flowchart_final_thumbnail = null;    // small image after the flowchart is completed
      this.flowchart_final_size = 1200;         // maximum size of images that can be the final image

      // Globals for section: Draw flowchart Preview Image

      this.flowchart_text_margin = 4;                                                // Margin between box and text
      this.flowchart_box_margin = 4;                                                 // Margin outside of the box
      this.flowchart_line_margin = 12;                                               // Margin for lines with child nodes
      this.flowchart_margin = 2 * (this.flowchart_text_margin + this.flowchart_box_margin);    // Margin for elements in the graph

      // light orange 0xffffd7b5
      // light orange 0xffFFD580
      // light red 0xffffb3b3
      // red       0xffff0000
      //                          blue        green       orange      magenta     cyan        yellow      lavender
      this.flowchart_colors =    [ 0xffb3d1ff, 0xffc2f0c2, 0xffffd7b5, 0xffffb3ff, 0xffb3f0ff, 0xffffffb3, 0xffdfd3ff ];      // For background
      this.flowchart_mask_color = 0xffe4e4f4;           // Distinct muted fill for mask nodes
      this.flowchart_mask_border_color = 0xff555570;
      this.flowchart_active_id_color = 0xff0055d4;      // For active node, strong blue
      this.flowchart_failed_color = 0xffff0000;         // For failed node, red
      this.flowchart_inactive_id_color = 0xFFD3D3D3;    // For inactive node, light gray
      this.flowchart_skipped_color = 0xff989898;        // For node that Auto decided not to use, dimmed
      this.flowchart_skipped_text_color = 0xff505050;
      this.flowchart_label_scrim_color = 0x983c3c3c;    // Translucent gray backdrop behind labels over background image

      this.flowchart_is_background_image = false;
      this.flowchart_garbagecollection_ctr = 0;

} // constructor end

setGUI(aigui) {
      this.gui = aigui;
}

// =============================================================================
// Section: Draw flowchart Preview Image
// =============================================================================

// Node structure elements for flowchart graph
// txt: text to be displayed
// type: "header", "parent", "child", "process", "mask"
// list: list of child nodes
// width: width of the node including margins for text and box
// height: height of the node including margins for text and box
// level: level in the graph
// boxwidth: width of the box, this is max box width in the level
//
// Optional node elements set during processing
// auto: operation was selected by an Auto option
// skipped: planned operation that an Auto option decided not to use
// failed: operation failed

// Node text with Auto information but without time
node_get_status_txt(node)
{
      if (node.skipped) {
            return node.txt + " (not used)";
      } else if (node.auto) {
            return node.txt + " (Auto)";
      } else {
            return node.txt;
      }
}

node_get_txt(node)
{
      if (this.par.flowchart_time.val) {
            return this.node_get_status_txt(node) + this.util.get_node_execute_time_str(node);
      } else {
            return this.node_get_status_txt(node);
      }
}

// True if node is currently running. While a mask is created its operations are
// not drawn so the mask node is shown as running.
flowchartNodeIsRunning(node)
{
      if (this.flowchart_stopped || this.global.flowchartActiveId <= 0) {
            return false;
      }
      return (node.id && node.id == this.global.flowchartActiveId)
             || (node.type == "mask" && this.flowchart_active && node === this.flowchartCurrent);
}

// Get child nodes that are drawn, empty childs are ignored
flowchartGraphVisibleChilds(parent)
{
      return parent.list.filter((node) => node.type != "child" || node.list.length > 0);
}

// Iterate size of the flowchart childs graph
flowchartGraphIterateChilds(parent, font, level)
{
      if (this.global.debug) console.writeln("flowchartGraphIterateChilds: level " + level);
      parent.level = level;
      var list = this.flowchartGraphVisibleChilds(parent);
      var width = 0;
      var height = 0;
      var node_boxwidth = 0;
      // iterate childs to get size
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (this.par.flowchart_debug.val) {
                  console.writeln("flowchartGraphIterateChilds: " + node.type + " " + this.node_get_txt(node));
            }
            node.width = font.width(this.node_get_txt(node)) + this.flowchart_margin;
            node.height = font.height + this.flowchart_margin;
            if (node.type != "parent") {
                  node_boxwidth = Math.max(node_boxwidth, node.width);
            }

            var size = this.flowchartGraphIterate(node, font, level);  // Iterate childs, parent node is a dummy node
            node.width = Math.max(size[0], node.width);
            node.height += size[1];

            width += node.width;
            height = Math.max(height, node.height);
      }
      for (var i = 0; i < list.length; i++) {
            if (list[i].type == "process" || list[i].type == "mask") {
                  list[i].level = parent.level;
            }
            list[i].boxwidth = node_boxwidth;
      }
      return [ width, height ];
}

// Iterate size of the flowchart graph
flowchartGraphIterate(parent, font, level)
{
      if (this.global.debug) console.writeln("flowchartGraphIterateChilds: level " + level);
      parent.level = level;
      var list = parent.list;
      var width = 0;
      var height = 0;
      var node_boxwidth = 0;
      // iterate childs to get size
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (this.par.flowchart_debug.val) {
                  console.writeln("flowchartGraphIterate: " + node.type + " " + this.node_get_txt(node));
            }
            node.width = font.width(this.node_get_txt(node)) + this.flowchart_margin;
            node.height = font.height + this.flowchart_margin;
            if (node.type != "parent") {
                  node_boxwidth = Math.max(node_boxwidth, node.width);
            }
            if (node.type == "header") {
                  if (node.list.length > 0) {
                        var size = this.flowchartGraphIterate(node, font, level + 1);
                        node.width = Math.max(size[0], node.width);
                        node.height += size[1];
                  }
            } else if (node.type == "parent") {
                  if (node.list.length > 0) {
                        var size = this.flowchartGraphIterateChilds(node, font, level + 1);
                        node.width = Math.max(size[0], node.width);
                        node.height = size[1];
                        if (this.flowchartGraphVisibleChilds(node).length > 1) {
                              // parent has no text but add space for connecting lines
                              node.height += 2 * this.flowchart_line_margin;
                        }
                  }
            } else if (node.type == "mask") {
                  // Ignore process steps to create a mask in graph
                  if (0 && node.list.length > 0) {
                        var size = this.flowchartGraphIterate(node, font, level + 1);
                        node.width = Math.max(size[0], node.width);
                        node.height += size[1];
                  }
            }
            width = Math.max(width, node.width);
            height += node.height;
      }
      for (var i = 0; i < list.length; i++) {
            if (list[i].type == "process" || list[i].type == "mask") {
                  list[i].level = parent.level;
            }
            list[i].boxwidth = node_boxwidth;
      }
      return [ width, height ];
}

flowchartLineColor()
{
      if (this.flowchart_is_background_image) {
            return 0xffffffff;      // white
      } else if (this.ppar.preview.black_background) {
            return 0xffe8e8e8;      // light gray on dark background
      } else {
            return 0xff202020;      // dark charcoal on light background
      }
}

flowchartCollectStats(parent, stats)
{
      for (var i = 0; i < parent.list.length; i++) {
            var node = parent.list[i];
            if (node.type == "process" || node.type == "mask") {
                  if (!node.skipped) {
                        stats.total++;
                        if (node.end_time) {
                              stats.timed++;
                        }
                        if (node.failed) {
                              stats.failed++;
                        }
                        if (node.start_time && (stats.min_start == null || node.start_time < stats.min_start)) {
                              stats.min_start = node.start_time;
                        }
                        if (node.end_time && (stats.max_end == null || node.end_time > stats.max_end)) {
                              stats.max_end = node.end_time;
                        }
                  }
            } else if (node.list && node.list.length > 0) {
                  this.flowchartCollectStats(node, stats);
            }
      }
}

flowchartSummaryText(rootnode)
{
      var stats = { total: 0, timed: 0, failed: 0, min_start: null, max_end: null };
      this.flowchartCollectStats(rootnode, stats);
      if (stats.total == 0) {
            return "";
      }
      var time_txt = "";
      if (this.flowchart_active) {
            var txt = this.flowchart_has_plan
                  ? "Running step " + Math.min(this.global.flowchartActiveId, stats.total) + " / " + stats.total
                  : "Running";
            if (this.par.flowchart_time.val && stats.min_start != null) {
                  time_txt = " (" + this.util.get_execute_time_str(stats.min_start, Date.now()) + ")";
            }
            return txt + time_txt;
      } else if (this.flowchart_stopped) {
            var txt = this.flowchart_canceled ? "Canceled" : "Stopped (failed)";
            if (this.par.flowchart_time.val && stats.min_start != null) {
                  var end_t = this.flowchart_stop_time || stats.max_end || Date.now();
                  time_txt = " (" + this.util.get_execute_time_str(stats.min_start, end_t) + ")";
            }
            return txt + time_txt;
      } else if (stats.timed > 0) {
            var txt = stats.failed > 0 ? "Completed (" + stats.failed + " failed)" : "Completed";
            if (this.par.flowchart_time.val && stats.min_start != null && stats.max_end != null) {
                  time_txt = " (" + this.util.get_execute_time_str(stats.min_start, stats.max_end) + ")";
            }
            return txt + time_txt;
      } else {
            return "Planned workflow (" + stats.total + " steps)";
      }
}

flowchartDrawLabelScrim(graphics, x0, y0, x1, y1, txt)
{
      if (!this.flowchart_is_background_image || !txt) {
            return;
      }
      var label_w = graphics.font.width(txt) + 2 * this.flowchart_text_margin;
      var mid_x = (x0 + x1) / 2;
      graphics.fillRect(mid_x - label_w / 2, y0, mid_x + label_w / 2, y1, new Brush(this.flowchart_label_scrim_color));
}

flowchartDrawText(graphics, x, y, node)
{
      if (!node.boxwidth) {
            this.util.throwFatalError("flowchartDrawText: boxwidth == null");
      }

      if (this.par.flowchart_debug.val) {
            console.writeln("flowchartDrawText: " + node.type + " " + this.node_get_txt(node) + " in: " + x + " " + y);
      }

      var drawbox = (node.type == "process" || node.type == "mask");

      var x0 = x + this.flowchart_box_margin;
      var y0 = y + this.flowchart_box_margin;
      var x1 = x + node.boxwidth - this.flowchart_box_margin;
      if (drawbox) {
            var y1 = y + node.height - this.flowchart_box_margin;
      } else {
            var y1 = y + graphics.font.height + 2 * this.flowchart_text_margin;
      }

      if (this.par.flowchart_debug.val) {
            console.writeln("flowchartDrawText: " + node.type + " " + this.node_get_txt(node) + " rect:" + x0 + " " + y0 + " " + x1 + " " + y1);
      }

      if (node.id && drawbox && this.global.flowchartActiveId > 0) {
            var check_special_color = true;
      } else {
            var check_special_color = false;
      }

      if (this.par.flowchart_debug.val) {
            console.writeln("flowchartDrawText: node.id " + node.id + ", flowchartActiveId " + this.global.flowchartActiveId);
      }
      var text_color = drawbox ? 0xff000000 : this.flowchartLineColor();
      var border_color = text_color;
      var border_width = 1;
      if (drawbox && node.skipped) {
            graphics.brush = new Brush( this.flowchart_skipped_color );
            text_color = this.flowchart_skipped_text_color;
            border_color = this.flowchart_skipped_text_color;
      } else if (drawbox && node.failed) {
            graphics.brush = new Brush( this.flowchart_failed_color );
            text_color = 0xffffffff;
            border_color = 0xffffffff;
            border_width = 2;
      } else if (drawbox && this.flowchartNodeIsRunning(node)) {
            graphics.brush = new Brush( this.flowchart_active_id_color );
            text_color = 0xffffffff;
            border_color = 0xffffffff;
            border_width = 2;
      } else if (check_special_color && node.id > this.global.flowchartActiveId) {
            graphics.brush = new Brush( this.flowchart_inactive_id_color );
            text_color = 0xff000000;
            border_color = 0xff606060;
      } else if (node.type == "mask") {
            graphics.brush = new Brush( this.flowchart_mask_color );
            text_color = 0xff222238;
            border_color = this.flowchart_mask_border_color;
      } else {
            graphics.brush = new Brush( this.flowchart_colors[node.level % this.flowchart_colors.length] );
      }

      var txt = this.node_get_txt(node);
      if (drawbox) {
            graphics.pen = new Pen(border_color, border_width);
            graphics.drawRect(x0, y0, x1, y1);
            graphics.pen = new Pen(text_color, 1);
      } else {
            this.flowchartDrawLabelScrim(graphics, x0, y0, x1, y1, txt);
            graphics.pen = new Pen(text_color, 1);
      }
      graphics.drawTextRect(x0, y0, x1, y1, txt, TextAlignment.Center | TextAlignment.VertCenter);
      graphics.pen = new Pen(this.flowchartLineColor(), 1);
}

// draw vertical lines for each child position
// loc == "top": lines go down from horizontal merge bar to top of each child
// loc == "bottom": lines go up from horizontal merge bar to bottom of each child
flowchartGraphDrawChildsConnectLines(parent, pos, graphics, loc)
{
      var list = this.flowchartGraphVisibleChilds(parent);
      var max_child_height = parent.height - 2 * this.flowchart_line_margin;
      var p = pos;
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (this.par.flowchart_debug.val) {
                  console.writeln("flowchartGraphDrawChildsConnectLines: " + node.type + " " + this.node_get_txt(node) + " " + p.x + " " + p.y);
            }
            var cx = p.x + node.width / 2;
            if (loc == "bottom") {
                  var top_y = p.y - this.flowchart_line_margin / 2 - Math.max(0, max_child_height - node.height);
                  graphics.drawLine(cx, top_y, cx, p.y);
            } else {
                  graphics.drawLine(cx, p.y, cx, p.y + this.flowchart_line_margin / 2);
            }
            p.x += node.width;
      }
}

// draw a line connecting child nodes
// position is the top middle position of the graph
flowchartGraphDrawChildsLine(parent, pos, graphics, loc)
{
      if (this.global.debug) console.writeln("flowchartGraphDrawChildsLine");
      var p = pos;

      p.y += this.flowchart_line_margin / 2;

      // Parent can be wider than its childs, use the width of childs
      // so that lines match with positions in flowchartGraphDrawChilds
      var list = this.flowchartGraphVisibleChilds(parent);
      var width = 0;
      for (var i = 0; i < list.length; i++) {
            width += list[i].width;
      }
      p.x -= width / 2;

      var childlen1 = list[0].width;
      var childlen2 = list[list.length - 1].width;

      // draw horizontal line connecting child nodes
      graphics.drawLine(p.x + childlen1 / 2, p.y, p.x + width - childlen2 / 2, p.y);

      if (loc == "top" || loc == "bottom") {
            this.flowchartGraphDrawChildsConnectLines(parent, { x: p.x, y: p.y }, graphics, loc);
      } else {
            this.util.throwFatalError("flowchartGraphDrawChildsLine: loc != top or bottom, " + loc);
      }
}

// Iterate size of the flowchart childs graph
// position is the middle position of the graph
flowchartGraphDrawChilds(parent, pos, graphics)
{
      if (this.global.debug) console.writeln("flowchartGraphDrawChilds");
      var list = this.flowchartGraphVisibleChilds(parent);
      var p = pos;
      // calculate child width
      var width = 0;
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            width += node.width;
      }
      // Calculate lest start position
      p.x -= width / 2;
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (node.type != "child") {
                  this.util.throwFatalError("flowchartGraphDrawChilds: node.type != child, type " + node.type + ", txt " + this.node_get_txt(node));
            }
            var middle_x = p.x + node.width / 2;
            var x = middle_x - node.boxwidth / 2;
            var y = p.y;
            if (this.par.flowchart_debug.val) {
                  console.writeln("flowchartGraphDraw: " + node.type + " " + this.node_get_txt(node) + " " + x + " " + y);
            }
            this.flowchartDrawText(graphics, x, y, node);
            this.flowchartGraphDraw(node, { x: middle_x, y: p.y + graphics.font.height + this.flowchart_margin }, graphics);
            p.x += node.width;
      }
}

// Iterate size of the flowchart graph
// pos is middle position of the node
flowchartGraphDraw(parent, pos, graphics)
{
      if (this.global.debug) console.writeln("flowchartGraphDraw");
      var list = parent.list;
      var p = pos;
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (node.type == "header") {
                  if (node.list.length > 0) {
                        var x = p.x - node.boxwidth / 2;
                        var y = p.y;
                        if (this.par.flowchart_debug.val) {
                              console.writeln("flowchartGraphDraw: " + node.type + " " + this.node_get_txt(node) + " " + x + " " + y);
                        }
                        this.flowchartDrawText(graphics, x, y, node);
                        this.flowchartGraphDraw(node, { x: p.x, y: p.y + graphics.font.height + this.flowchart_margin }, graphics);
                  }
            } else if (node.type == "parent") {
                  if (this.par.flowchart_debug.val) {
                        console.writeln("flowchartGraphDraw: " + node.type + " " + node.type + " " + this.node_get_txt(node));
                  }
                  if (node.list.length > 0) {
                        var connect_lines = this.flowchartGraphVisibleChilds(node).length > 1;
                        if (connect_lines) {
                              var parent_margin = this.flowchart_line_margin;
                              this.flowchartGraphDrawChildsLine(node, { x: p.x, y: p.y }, graphics, "top");
                        } else {
                              var parent_margin = 0;
                        }
                        this.flowchartGraphDrawChilds(node, { x: p.x, y: p.y + parent_margin }, graphics);
                        if (connect_lines) {
                              this.flowchartGraphDrawChildsLine(node, { x: p.x, y: p.y + node.height - parent_margin }, graphics, "bottom");
                        }
                  }
            } else {
                  // process or mask
                  var x = p.x - node.boxwidth / 2;
                  var y = p.y;
                  if (this.par.flowchart_debug.val) {
                        console.writeln("flowchartGraphDraw: " + node.type + " " + this.node_get_txt(node) + " " + x + " " + y);
                  }
                  this.flowchartDrawText(graphics, x, y, node);
            }
            p.y += node.height;
      }
}

// Draw a graphical version of the workflow
flowchartGraph(rootnode, current_preview_image, txt)
{
      if (this.par.flowchart_debug.val) {
            console.writeln("flowchart Graph");
      }
      if (rootnode == null || rootnode.list.length == 0) {
            console.writeln("No flowchart");
            return null;
      }
      if (this.global.is_processing == this.global.processing_state.none) {
            this.flowchartPrint(rootnode);
      }
      if (!this.global.use_preview) {
            return null;
      }
      if (!this.global.interactiveMode) {
            return null;
      }
      if (this.gui == null || this.gui.previewControl == null) {
            return null;
      }

      if (this.global.debug) console.writeln("flowchartGraph:" + (current_preview_image == null ? "no current preview image" : "current preview image " + current_preview_image.width + "x" + current_preview_image.height));

      var fontsize = 8;
      var font = new Font( FontFamily.SansSerif, fontsize );

      var size = this.flowchartGraphIterate(rootnode, font, 0);
      var summary_txt = this.flowchartSummaryText(rootnode);

      var margin = 50;
      var summary_w = summary_txt ? font.width(summary_txt) + this.flowchart_margin : 0;
      var width = Math.max(size[0], summary_w) + margin;
      var height = size[1] + margin;

      // Use the real size of the preview if available so the flowchart can be
      // shown 1:1 without scaling
      var viewport = this.gui.previewControl.scrollbox.viewport;
      if (viewport.width >= 100 && viewport.height >= 100) {
            var preview_width = viewport.width;
            var preview_height = viewport.height;
      } else {
            var preview_width = this.ppar.preview.side_preview_width;
            var preview_height = this.ppar.preview.side_preview_height;
      }

      // We have " / 2" below to keep text size readable
      width = Math.max(width, preview_width / 2);
      height = Math.max(height, preview_height / 2);

      if (this.par.flowchart_debug.val || this.par.debug.val) {
            console.writeln("flowchartGraph:background bitmap " + width + "x" + height);
      }

      var bitmap;
      var draw_scale = 1;
      var offset_x = 0;
      var offset_y = 0;

      if (current_preview_image != null && this.par.flowchart_background_image.val) {
            // Draw vector graphics directly onto the background image so text and lines stay crisp
            this.flowchart_is_background_image = true;
            if (this.global.debug) console.writeln("flowchartGraph:draw background image");
            if (this.par.flowchart_debug.val || this.par.debug.val) {
                  console.writeln("flowchartGraph:image " + current_preview_image.width + "x" + current_preview_image.height);
            }
            bitmap = current_preview_image.render();
            draw_scale = Math.min(bitmap.width / width, bitmap.height / height);
            offset_x = (bitmap.width - width * draw_scale) / 2;
            offset_y = (bitmap.height - height * draw_scale) / 2;
      } else {
            // Without a background image the preview would zoom in a small bitmap
            // and text would look blocky. Draw the flowchart scaled to the preview
            // size instead so text is drawn sharp and the preview shows it 1:1.
            this.flowchart_is_background_image = false;
            txt = null;
            draw_scale = Math.max(1, Math.min(preview_width / width, preview_height / height));
            var bg_color = this.ppar.preview.black_background ? 0xff222222 : 0xffd8d8d8;
            bitmap = this.util.createEmptyBitmap(Math.floor(width * draw_scale), Math.floor(height * draw_scale), bg_color);
            if (this.global.debug) console.writeln("flowchartGraph:no background image");
      }

      var graphics = new Graphics(bitmap);
      graphics.antialiasing = true;
      if (offset_x != 0 || offset_y != 0) {
            graphics.translateTransformation(offset_x, offset_y);
      }
      if (draw_scale != 1) {
            graphics.scaleTransformation(draw_scale, draw_scale);
      }
      graphics.font = font;
      graphics.transparentBackground = true;
      graphics.pen = new Pen(this.flowchartLineColor(), 1);

      if (summary_txt) {
            var sy0 = this.flowchart_box_margin;
            var sy1 = Math.min(margin / 2 - 2, sy0 + font.height + 2 * this.flowchart_text_margin);
            this.flowchartDrawLabelScrim(graphics, 0, sy0, width, sy1, summary_txt);
            graphics.drawTextRect(0, sy0, width, sy1, summary_txt, TextAlignment.Center | TextAlignment.VertCenter);
      }

      this.flowchartGraphDraw(rootnode, { x: width / 2, y: margin / 2 }, graphics);

      graphics.end();

      if (this.par.flowchart_debug.val) {
            console.writeln("flowchartGraph:show bitmap");
      }

      if (0 && this.global.flowchart_image != null && this.global.flowchart_image.width == bitmap.width && this.global.flowchart_image.height == bitmap.height) {
            if (this.global.debug) console.writeln("flowchartGraph:use existing flowchart image and blend");
            this.global.flowchart_image.blend(bitmap);
      } else {
            if (this.global.debug) console.writeln("flowchartGraph:create new flowchart image");
            if (this.global.flowchart_image != null) {
                  this.global.flowchart_image.free();
            }
            this.global.flowchart_image = this.util.createImageFromBitmap(bitmap);
      }
      bitmap.clear();
      if (this.flowchart_garbagecollection_ctr++ > 5) {
            this.util.runGarbageCollection();
            this.flowchart_garbagecollection_ctr = 0;
      }

      if (this.par.flowchart_debug.val) {
            console.writeln("flowchartGraph:end");
      }

      return { image: this.global.flowchart_image, text: txt, background_image: this.flowchart_is_background_image };
}

// =============================================================================
// Section: Collect flowchart data from processing engine
// =============================================================================

flowchartNewNode(type, txt)
{
      return { type: type, txt: txt, list: [], id: this.global.flowchartActiveId, start_time: null, end_time: null };
}

// Find the operation from the flowchart generated before processing. Operations
// are matched in order. If the next operation does not match, the operation is
// searched from a few operations ahead. If found, the skipped operations were not
// run, for example a step that was decided not to run during processing, and they
// are removed. If not found, the operation is not in the generated flowchart and
// the position is not changed so that the following operations still match.
// If auto is true the operation was selected by an Auto option.
flowchartCheckOperationList(type, txt, auto = false)
{
      if (this.global.debug) console.writeln("flowchartCheckOperationList");
      const lookahead = 5;
      var node = null;
      var list = this.global.flowchartOperationList;
      var nodepos = this.global.flowchartActiveId;     // position of the next operation
      if (list.length > 0) {
            var matchpos = -1;
            for (var i = nodepos; i < list.length && i <= nodepos + lookahead; i++) {
                  if (list[i].txt == txt) {
                        matchpos = i;
                        break;
                  }
            }
            if (matchpos >= 0) {
                  if (matchpos > nodepos) {
                        if (this.par.flowchart_debug.val) console.writeln("flowchartCheckOperationList:skip " + (matchpos - nodepos) + " operations before " + txt);
                        for (var i = nodepos; i < matchpos; i++) {
                              this.flowchart_not_run.push(list[i].txt);
                        }
                        this.flowchartRemoveListRange(nodepos, matchpos);
                        list = this.global.flowchartOperationList;
                  }
                  if (this.par.flowchart_debug.val) console.writeln("flowchartCheckOperationList:match " + txt + " at " + nodepos);
                  // Use previously created node
                  node = list[nodepos];
                  this.global.flowchartActiveId = nodepos + 1;
            } else {
                  if (this.par.flowchart_debug.val) console.writeln("flowchartCheckOperationList:mismatch " + txt + ", next operation " + (nodepos < list.length ? list[nodepos].txt : "none"));
                  if (this.flowchart_auto_added.indexOf(txt) < 0) {
                        this.flowchart_unplanned.push(txt);
                  }
            }
      } else {
            if (this.par.flowchart_debug.val) console.writeln("flowchartCheckOperationList:flowchartOperationList is empty, txt " + txt);
            this.global.flowchartActiveId++;
      }
      if (node == null) {
            node = this.flowchartNewNode(type, txt);
            if (this.flowchart_auto_added.indexOf(txt) >= 0) {
                  auto = true;
            }
      }
      if (auto) {
            node.auto = true;
      }
      this.flowchartOperationList.push(node);

      return node;
}

// Remove operations from position first up to but not including position last
// in the flowchart generated before processing. Operation ids are renumbered so
// they match operation positions.
flowchartRemoveListRange(first, last)
{
      var list = this.global.flowchartOperationList;
      var removed = list.slice(first, last);
      var newlist = list.slice(0, first).concat(list.slice(last));
      for (var i = 0; i < newlist.length; i++) {
            newlist[i].id = i + 1;
      }
      this.global.flowchartOperationList = newlist;
      if (this.global.flowchartData != null) {
            this.flowchartRemoveNodes(this.global.flowchartData, removed);
      }
}

// If auto is true the operation was selected by an Auto option
flowchartOperation(txt, auto = false)
{
      this.util.reportProgress("Process begin " + txt);
      if (!this.flowchart_active) {
            return null;
      }
      this.flowchart_operation_level++;
      console.writeln("Process begin " + txt);
      if (this.par.flowchart_debug.val) console.writeln("flowchartOperation " + txt + ", flowchart_operation_level: " + this.flowchart_operation_level);
      var node = this.flowchartCheckOperationList("process", txt, auto);
      this.flowchartRecordBegin(node);
      this.flowchartCurrent.list.push( node );
      this.gui.flowchartUpdated();
      node.start_time = Date.now();
      return node;
}

// Rename operations that are not yet run in the previously generated flowchart.
// Used when an operation is selected during processing, like stretching method
// selected by sky analysis, so the flowchart shown during processing matches
// what is actually run. If first_only is true only the next operation is renamed.
flowchartRenameOperations(oldtxt, newtxt, first_only = false)
{
      var list = this.global.flowchartOperationList;
      var count = 0;
      for (var i = 0; i < list.length; i++) {
            if (list[i].id > this.global.flowchartActiveId && list[i].txt == oldtxt) {
                  list[i].txt = newtxt;
                  list[i].auto = true;
                  count++;
                  if (first_only) {
                        break;
                  }
            }
      }
      if (count > 0) {
            console.writeln("Flowchart: renamed " + count + " operations from " + oldtxt + " to " + newtxt);
            this.gui.flowchartUpdated();
      }
}

// Remove operations that are not yet run from the operations of the previously
// generated flowchart. Used when an Auto option decides during processing that an
// operation is not run, like Auto drizzle. Operations are not removed from the
// flowchart, they are shown as not used.
// Operation ids are renumbered so they match operation positions.
// If first_only is true only the next operation is removed.
flowchartRemoveOperations(txt, first_only = false)
{
      var list = this.global.flowchartOperationList;
      var removed = [];
      var newlist = [];
      for (var i = 0; i < list.length; i++) {
            if (list[i].id > this.global.flowchartActiveId && list[i].txt == txt && !(first_only && removed.length > 0)) {
                  removed.push(list[i]);
            } else {
                  newlist.push(list[i]);
            }
      }
      if (removed.length == 0) {
            return;
      }
      for (var i = 0; i < newlist.length; i++) {
            newlist[i].id = i + 1;
      }
      this.global.flowchartOperationList = newlist;
      for (var i = 0; i < removed.length; i++) {
            removed[i].skipped = true;
      }
      console.writeln("Flowchart: removed " + removed.length + " operations " + txt);
      this.gui.flowchartUpdated();
}

// Operation that is not in the previously generated flowchart but an Auto option
// decides during processing to run it, like narrowband linear fit after sky analysis
// changed the stretching method. It is added as a new node when run and it is not
// logged as an unplanned operation.
flowchartAutoAddedOperation(txt)
{
      if (this.flowchart_auto_added.indexOf(txt) < 0) {
            this.flowchart_auto_added.push(txt);
      }
      console.writeln("Flowchart: added operation " + txt);
}

// Find path from parent to node, returns an array of nodes or null if not found
flowchartFindPath(parent, node)
{
      if (parent === node) {
            return [ parent ];
      }
      for (var i = 0; i < parent.list.length; i++) {
            var path = this.flowchartFindPath(parent.list[i], node);
            if (path != null) {
                  return [ parent ].concat(path);
            }
      }
      return null;
}

// Find a node in the current flowchart that corresponds to a node in the generated
// flowchart. Operations that were run are the same nodes in both flowcharts, other
// nodes are found using operations below them. Returns { parent, index } or null.
flowchartFindRunNode(runroot, node, depth = 0, topnode = node)
{
      if (node.type == "process" || node.type == "mask") {
            var path = this.flowchartFindPath(runroot, node);
            var pos = path != null ? path.length - 1 - depth : 0;
            if (pos < 1 || path[pos].type != topnode.type) {
                  return null;
            }
            return { parent: path[pos - 1], index: path[pos - 1].list.indexOf(path[pos]) };
      }
      for (var i = 0; i < node.list.length; i++) {
            var res = this.flowchartFindRunNode(runroot, node.list[i], depth + 1, topnode);
            if (res != null) {
                  return res;
            }
      }
      return null;
}

// Add operations that Auto decided not to use from the generated flowchart to the
// flowchart of the operations that were run. Position is found using the closest
// operations that were run in the same branch.
flowchartAddSkippedNodes(parent, runroot)
{
      var list = parent.list;
      for (var i = 0; i < list.length; i++) {
            if (!list[i].skipped) {
                  if (list[i].type != "process" && list[i].type != "mask") {
                        this.flowchartAddSkippedNodes(list[i], runroot);
                  }
                  continue;
            }
            var pos = null;
            for (var j = i - 1; j >= 0 && pos == null; j--) {
                  pos = this.flowchartFindRunNode(runroot, list[j]);
                  if (pos != null) {
                        pos.index++;      // add after the previous node
                  }
            }
            for (var j = i + 1; j < list.length && pos == null; j++) {
                  pos = this.flowchartFindRunNode(runroot, list[j]);
            }
            if (pos != null) {
                  pos.parent.list.splice(pos.index, 0, list[i]);
            }
      }
}

flowchartRemoveNodes(parent, nodes)
{
      parent.list = parent.list.filter((node) => nodes.indexOf(node) == -1);
      for (var i = 0; i < parent.list.length; i++) {
            this.flowchartRemoveNodes(parent.list[i], nodes);
      }
}

flowchartOperationEnd(node)
{
        if (this.par.flowchart_debug.val) console.writeln("engine_end_process " + node.txt + ", flowchart.flowchart_operation_level: " + this.flowchart_operation_level);
        this.flowchart_operation_level--;
        node.end_time = Date.now();
        this.flowchartRecordEnd(node);
}

// Special handling for new mask since we want to
// hide suboperations when creating a mask.
flowchartMaskBegin(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartMaskBegin " + txt);
      }
      var node = this.flowchartCheckOperationList("mask", txt);
      if (node.list.length > 0) {
            /* Node is reused from the previous flowchart run and it already has
             * the suboperations from that run. Clear them so that suboperations
             * from this run are not added to the old ones.
             */
            node.list = [];
      }
      this.flowchartRecordBegin(node);
      this.flowchartStack.push(this.flowchartCurrent);
      var newFlowchartCurrent = node;
      this.flowchartCurrent.list.push(newFlowchartCurrent);
      this.flowchartCurrent = newFlowchartCurrent;
}

flowchartMaskEnd(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartMaskEnd " + (txt != null ? txt : "null"));
      }
      this.flowchartRecordEnd(this.flowchartCurrent);
      this.flowchartCurrent = this.flowchartStack.pop();
}

flowchartParentBegin(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartParentBegin " + txt);
      }
      this.flowchartStack.push(this.flowchartCurrent);
      var newFlowchartCurrent = this.flowchartNewNode("parent", txt);
      this.flowchartCurrent.list.push(newFlowchartCurrent);
      this.flowchartCurrent = newFlowchartCurrent;
}

flowchartParentEnd(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartParentEnd " + (txt != null ? txt : "null"));
      }
      if (this.flowchartCurrent.type != "parent") {
            this.util.addWarningStatus("flowchartParentEnd, current node type " + this.flowchartCurrent.type + " is not parent, node txt:" + this.flowchartCurrent.txt);
            this.flowchartCancel();
            return;
      }
      this.flowchartCurrent = this.flowchartStack.pop();
      this.flowchartCleanup(this.flowchartCurrent);
}

flowchartChildBegin(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartChildBegin " + txt);
      }
      if (this.flowchartCurrent.type != "parent" && this.flowchartCurrent.type != "child") {
            this.util.addWarningStatus("flowchartChildBegin, current node type " + this.flowchartCurrent.type + " is not parent or child, node txt:" + this.flowchartCurrent.txt);
            this.flowchartCancel();
            return;
      }
      this.flowchartStack.push(this.flowchartCurrent);
      var newFlowchartCurrent = this.flowchartNewNode("child", txt);
      this.flowchartCurrent.list.push(newFlowchartCurrent);
      this.flowchartCurrent = newFlowchartCurrent;
      this.gui.flowchartUpdated();
}

flowchartChildEnd(txt)
{
      if (!this.flowchart_active) {
            return;
      }
      if (this.global.get_flowchart_data) {
            if (this.par.flowchart_debug.val) console.writeln("flowchartChildEnd " + (txt != null ? txt : "null"));
      }
      if (this.flowchartCurrent.type != "child") {
            this.util.addWarningStatus("flowchartChildEnd, current node type " + this.flowchartCurrent.type + " is not child, node txt:" + this.flowchartCurrent.txt);
            this.flowchartCancel();
            return;
      }
      this.flowchartCurrent = this.flowchartStack.pop();
      this.gui.flowchartUpdated();
}

// Remove empty nodes
flowchartCleanupChilds(parent)
{
      if (this.global.debug) console.writeln("flowchartCleanupChilds");
      var removed = false;
      var list = parent.list;
      var newlist = [];

      // filter list first
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (this.par.debug.val) {
                  console.writeln("flowchartCleanupChilds: " + node.txt);
            }
            if (node.type != "child") {
                  this.util.addWarningStatus("flowchartCleanupChilds: node.type " + node.type + " is not child, node txt:" + node.txt);
                  parent.list = [];
                  return false;
            }
            if (node.list.length == 0) {
                  if (node.type == "process") {
                        this.util.addWarningStatus("flowchartCleanupChilds: node.type == process, node txt:" + node.txt);
                        parent.list = [];
                        return false;
                  }
                  removed = true;
                  continue;
            }
            newlist.push(node);
      }
      parent.list = newlist;
      list = newlist;
      
      // cleanup child nodes
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (this.flowchartCleanup(node)) {
                  removed = true;
            }
      }
      return removed;
}

// Remove empty nodes
flowchartCleanup(parent)
{
      if (this.global.debug) console.writeln("flowchartCleanup");
      var removed = false;
      var list = parent.list;

      // filter list first
      var newlist = [];
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (node.type == "header" && node.list.length == 0) {
                  removed = true;
                  continue;
            } else if (node.type == "parent" && node.list.length == 0) {
                  removed = true;
                  continue;
            } else if (node.type == "mask" && node.list.length == 0) {
                  removed = true;
                  continue;
            }
            newlist.push(node);
      }
      parent.list = newlist;
      list = newlist;

      // cleanup child nodes
      for (var i = 0; i < list.length; i++) {
            var node = list[i];
            if (node.type == "header") {
                  if (this.flowchartCleanup(node)) {
                        removed = true;
                  }
            } else if (node.type == "parent") {
                  if (this.flowchartCleanupChilds(node)) {
                        removed = true;
                  }
            } else if (node.type == "mask") {
                  if (this.flowchartCleanup(node)) {
                        removed = true;
                  }
            }
      }
      return removed;
}

flowchartPrintList(list, indent, testmode = false)
{
      if (this.global.debug) console.writeln("flowchartPrintList");
      for (var i = 0; i < list.length; i++) {
            var item = list[i];
            if (testmode && item.skipped) {
                  continue;   // log only operations that were run
            }
            // Test mode log has only operation names so that it can be compared between runs
            var txt = indent + (testmode ? item.txt : this.node_get_status_txt(item));
            if (testmode) {
                  this.global.testmode_log += txt + "\n";
            } else {
                  console.writeln(txt + this.util.get_node_execute_time_str(item));
            }
            if (item.type == "header") {
                  this.flowchartPrintList(item.list, indent + "  ", testmode);
            } else if (item.type == "child") {
                  this.flowchartPrintList(item.list, indent + "  ", testmode);
            } else if (item.type == "parent") {
                  this.flowchartPrintList(item.list, indent + "  ", testmode);
            } else if (item.type == "mask") {
                  this.flowchartPrintList(item.list, indent + "  ", testmode);
            }
      }
}

flowchartPrint(rootnode, testmode = false)
{
      if (rootnode == null) {
            console.writeln("No flowchart");
            return;
      }
      if (!testmode) {
            console.noteln("Flowchart:");
      }
      this.flowchartPrintList(rootnode.list, "  ", testmode);
}

flowchartReset()
{
      console.writeln("flowchartReset");
      this.flowchart_active = false;
      this.flowchartCurrent = null;
      this.flowchartStack = [];
      this.flowchartOperationList = [];

      this.global.flowchartData = null;
      this.global.flowchartActiveId = 0;
      this.global.flowchartOperationList = [];

      this.flowchart_operation_level = 0;
      this.flowchart_has_plan = false;
      this.flowchart_not_run = [];
      this.flowchart_unplanned = [];
      this.flowchart_auto_added = [];
      this.flowchart_stopped = false;
      this.flowchart_canceled = false;
      this.flowchart_stop_time = null;
      this.recordEnhancementsCancel();
}

// Processing stopped to an error or it was canceled. Mark the operation that was
// running as failed if it was not canceled. Error is saved with the flowchart.
flowchartStopped(canceled, error = null)
{
      var error_txt = !canceled && error != null ? String(error) : null;
      var enhancements = this.flowchartEnhancements;
      if (enhancements != null) {
            // Flowchart is completed but enhancements failed
            var enhancement = this.flowchartRecordNode();
            if (enhancement != null && !canceled) {
                  enhancement.failed = true;
            }
            this.recordEnhancementsEnd(enhancements.image, false);
            enhancements.status = canceled ? "canceled" : "failed";
            enhancements.error = error_txt;
      }
      if (!this.flowchart_active) {
            var run = this.global.flowchartData != null ? this.global.flowchartData.run : null;
            var enhancements_recorded = enhancements != null && enhancements.list.length > 0;
            if (!canceled && !enhancements_recorded && run && run.run_id == String(this.gui.engine.script_start_time)) {
                  // Processing steps are completed but the run failed after them, for example when saving images
                  run.status = "failed";
                  run.error = error_txt;
            }
            return;
      }
      var node = this.flowchartOperationList.length > 0 ? this.flowchartOperationList[this.flowchartOperationList.length - 1] : null;
      if (!canceled && node != null && !node.end_time) {
            node.failed = true;
            if (this.flowchartCurrent.type == "mask") {
                  // Operations inside a mask are not drawn
                  this.flowchartCurrent.failed = true;
            }
      }
      this.flowchart_stopped = true;
      this.flowchart_canceled = !!canceled;
      this.flowchart_stop_time = Date.now();
      this.flowchart_active = false;
      this.flowchartRecordRun(canceled ? "canceled" : "failed", error_txt);
      if (this.gui) {
            this.gui.flowchartUpdated();
      }
}

flowchartCancel()
{
      console.writeln("flowchartCancel");
      this.flowchartReset();
}

flowchartInit(txt)
{
      console.writeln("flowchartInit");
      this.flowchartCurrent = this.flowchartNewNode("header", txt);
      this.flowchartStack = [];
      this.flowchartOperationList = [];
      if (this.global.flowchartOperationList.length == 0) {
            // No previous flowchart data, use current flowchart
            console.writeln("flowchartInit, no previous flowchart data");
            this.global.flowchartData = this.flowchartCurrent;
      } else {
            // Use previous flowchart data
            console.writeln("flowchartInit, use previous flowchart data");
      }

      this.global.flowchartActiveId = 0;
      this.flowchart_operation_level = 0;

      // Differences to the flowchart generated before processing, logged at the end
      this.flowchart_has_plan = this.global.flowchartOperationList.length > 0;
      this.flowchart_not_run = [];
      this.flowchart_unplanned = [];
      this.flowchart_auto_added = [];
      this.flowchart_stopped = false;
      this.flowchart_canceled = false;
      this.flowchart_stop_time = null;
      this.flowchartRecordReset();

      this.flowchart_active = true;
}

// Log differences between the flowchart generated before processing and the
// operations that were run. Operations removed or renamed by Auto decisions are
// not differences. Other differences mean that the flowchart generation does not
// follow the processing and the flowchart shown during processing is not correct.
flowchartLogDifferences()
{
      if (!this.flowchart_has_plan) {
            return;
      }
      var list = this.global.flowchartOperationList;
      var not_run = this.flowchart_not_run.concat(list.slice(this.global.flowchartActiveId).map((node) => node.txt));
      var unplanned = this.flowchart_unplanned;
      var txt = "Flowchart: " + not_run.length + " planned operations not run" +
                (not_run.length > 0 ? " (" + not_run.join(", ") + ")" : "") +
                ", " + unplanned.length + " unplanned operations" +
                (unplanned.length > 0 ? " (" + unplanned.join(", ") + ")" : "");
      if (not_run.length > 0 || unplanned.length > 0) {
            console.warningln(txt);
      } else {
            console.writeln(txt);
      }
}

flowchartDone()
{
      if (!this.flowchart_active) {
            return;
      }
      console.writeln("flowchartDone");
      this.flowchartLogDifferences();
      this.flowchart_active = false;
      this.global.flowchartActiveId = 0;
      if (this.flowchart_has_plan && this.global.flowchartData != null) {
            this.flowchartAddSkippedNodes(this.global.flowchartData, this.flowchartCurrent);
      }
      this.global.flowchartData = this.flowchartCurrent;
      this.global.flowchartOperationList = this.flowchartOperationList;

      // Iterate cleanup to remove empty nodes
      for (var i = 0; i < 10; i++) {
            if (!this.flowchartCleanup(this.global.flowchartData)) {
                  break;
            }
      }
      this.flowchartRecordRun(this.global.get_flowchart_data ? "planned" : "done");
      
      this.gui.flowchartUpdated();
}

// =============================================================================
// Section: Record processing details to flowchart nodes
// =============================================================================

// Details are recorded to the flowchart nodes when processing is run, not when
// flowchart is generated before processing. Nodes are saved to the setup file so
// also the details are saved.
//
// Optional node elements for details
// log: array of processing step texts
// warnings: array of warning and error texts
// actions: array of things done in the step, in the order they were run
//      { kind: "process", processId, txt, image, changed, source }
//            changed: parameters that differ from process defaults, null if not known
//            source: JavaScript source without read-only properties
//      { kind: "window", source }
//            source: JavaScript source for copying, renaming etc. of windows
//      Actions that were run between steps are recorded to the next step and
//      they have an element before: true.
//      Actions that create masks have an element mask: true.
// image: image id after the step
// decisions: array of Auto decisions for the step { what, choice, reason }
// quality: measured image quality, only in the ImageAnalysis step
//      { total, weight, images: [ { name, filter, fwhm, eccentricity, stars, snr, scale, weight, left_out, reference } ] }
//            total: number of files, can be more than images if only part of them was measured
//            weight: option used to calculate image weights
//            fwhm in pixels, scale in arcseconds/pixel or zero if not known
//            left_out: reason if the image was not used, it does not have a weight
//            reference: true for the star alignment reference image
//
// The top level node has an element run, see getFlowchartRunInfo in the engine.

flowchartIsRecording()
{
      return (this.flowchart_active || this.flowchartEnhancements != null) && !this.global.get_flowchart_data;
}

// Clear details, node can be from the flowchart generated before processing
flowchartRecordBegin(node)
{
      if (!this.flowchartIsRecording()) {
            return;
      }
      node.log = this.flowchart_pending_log;
      node.warnings = [];
      node.actions = this.flowchart_pending_actions;
      node.image = null;
      node.thumbnail = null;
      node.quality = null;
      this.flowchart_pending_log = [];
      this.flowchart_pending_actions = [];
      this.flowchartOpenNodes.push(node);
}

flowchartRecordEnd(node)
{
      var pos = this.flowchartOpenNodes.lastIndexOf(node);
      if (pos >= 0) {
            this.flowchartOpenNodes.length = pos;
      }
}

// Get node for the step that is currently running, null if we are between steps
flowchartRecordNode()
{
      return this.flowchartOpenNodes.length > 0 ? this.flowchartOpenNodes[this.flowchartOpenNodes.length - 1] : null;
}

// Forget texts that are not related to the next step
recordClearPending()
{
      this.flowchart_pending_log = [];
}

recordLog(txt)
{
      const max_pending = 5;        // Older texts are not likely to be related to the next step
      if (!this.flowchartIsRecording()) {
            return;
      }
      if (this.flowchartEnhancements != null && /^(Processing|Completed): /.test(txt)) {
            // Already in the log, see recordEnhancementBegin
            return;
      }
      var node = this.flowchartRecordNode();
      if (node != null) {
            node.log.push(txt);
      } else {
            this.flowchart_pending_log.push(txt);
            if (this.flowchart_pending_log.length > max_pending) {
                  this.flowchart_pending_log.shift();
            }
      }
}

// Record image quality to a step that can be already completed
recordQuality(node, quality)
{
      if (node && this.flowchartIsRecording()) {
            node.quality = quality;
      }
}

recordWarning(txt)
{
      if (!this.flowchartIsRecording()) {
            return;
      }
      var node = this.flowchartRecordNode();
      if (node != null) {
            node.warnings.push(txt);
      } else {
            this.recordLog(txt);
      }
}

flowchartRecordAction(action)
{
      var node = this.flowchartRecordNode();
      if (this.global.creating_mask) {
            action.mask = true;
      }
      if (node != null) {
            node.actions.push(action);
      } else {
            action.before = true;
            this.flowchart_pending_actions.push(action);
      }
}

// Record executed process, source is the JavaScript source of obj
recordProcess(obj, source, txt, imageId)
{
      if (!this.flowchartIsRecording()) {
            return;
      }
      source = this.flowchartWritableSource(source);
      this.flowchartRecordAction({ kind: "process", processId: obj.processId(), txt: txt, image: imageId,
                                   changed: this.flowchartChangedParameters(obj, source), source: source });
}

recordWindowAction(source)
{
      if (!this.flowchartIsRecording()) {
            return;
      }
      this.flowchartRecordAction({ kind: "window", source: source.trim() });
}

recordImage(node, imageId)
{
      if (this.flowchartIsRecording()) {
            node.image = imageId;
      }
}

// Remove read-only properties from the process source. They are in a comment at the
// end of the source and can be very large, like star pairs in StarAlignment.
flowchartWritableSource(source)
{
      var pos = source.search(/\r?\n\/\*\r?\n \* Read-only properties/);
      return pos >= 0 ? source.substring(0, pos) : source;
}

// Parse process source to an object of parameter name and value text. Value can have
// multiple lines.
flowchartParseSource(source)
{
      var params = {};
      var name = null;
      var lines = source.split(/\r?\n/);
      for (var i = 0; i < lines.length; i++) {
            var m = lines[i].match(/^P\.(\w+) = (.*)$/);
            if (m) {
                  name = m[1];
                  params[name] = m[2];
            } else if (name != null) {
                  params[name] += "\n" + lines[i];
            }
      }
      for (var x in params) {
            params[x] = params[x].trim().replace(/;$/, "");
      }
      return params;
}

// Shorten a parameter value. File paths must not be cut in the middle because directory names
// are later removed only from complete paths, so cut at the end of a line if possible.
flowchartShortenValue(value, max_length)
{
      var pos = value.lastIndexOf("\n", max_length);
      if (pos > 0) {
            return value.substring(0, pos);
      }
      return value.substring(0, max_length).replace(/"(?:[A-Za-z]:)?[\\\/][^"]*$/, "");
}

// Get parameters that are different from the process default values. Returns null
// if default values are not available.
flowchartChangedParameters(obj, source)
{
      const max_length = 1000;      // Full value is in the source
      try {
            var processId = obj.processId();
            if (this.flowchart_process_defaults[processId] == undefined) {
                  var defaults = new (obj.constructor)();
                  this.flowchart_process_defaults[processId] = this.flowchartParseSource(this.flowchartWritableSource(defaults.toSource()));
            }
            var default_params = this.flowchart_process_defaults[processId];
            var params = this.flowchartParseSource(source);
            var changed = {};
            for (var x in params) {
                  if (params[x] === default_params[x]) {
                        continue;
                  }
                  if (params[x].length > max_length) {
                        changed[x] = this.flowchartShortenValue(params[x], max_length) + "\n... (" + params[x].length + " characters)";
                  } else {
                        changed[x] = params[x];
                  }
            }
            return changed;
      } catch (ex) {
            console.writeln("flowchartChangedParameters: " + ex);
            return null;
      }
}

// Check if Auto decision is for the node. Channel is the name of the closest channel
// branch, like L or H.
flowchartIsDecisionForNode(decision, node, channel)
{
      const tool_operations = {
            "ABE": "AutomaticBackgroundExtractor",
            "SPCC": "SpectrophotometricColorCalibration"
      };
      var name = node.txt.split(":")[0];
      var postfix = node.txt.substring(name.length);
      var choice = tool_operations[decision.choice] ? tool_operations[decision.choice] : decision.choice;

      switch (decision.what) {
            case "image stretching":
                  return name == choice && postfix != ":mask" && postfix != ":stars";
            case "color calibration":
                  return name == choice && postfix != ":stars";
            case "color calibration RGB stars":
                  return name == choice && postfix == ":stars";
            case "drizzle":
                  return name == "DrizzleIntegration" || name == "Auto drizzle";
            case "noise removal tool":
                  return name == choice && (name != "MultiscaleLinearTransform" || postfix == ":noise");
            case "deconvolution tool":
                  return name == choice && (name != "MultiscaleLinearTransform" || postfix.startsWith(":sharpen"));
            case "gradient correction tool":
            case "star removal tool":
                  return name == choice;
      }
      if (decision.what.startsWith("local normalization")) {
            var decision_channel = decision.what.substring("local normalization".length).trim();
            return (name == "LocalNormalization" || name == "Auto local normalization") &&
                   (decision_channel == "" || decision_channel == channel);
      }
      return false;
}

flowchartAddDecisions(parent, decisions, channel)
{
      for (var i = 0; i < parent.list.length; i++) {
            var node = parent.list[i];
            if (node.type == "process") {
                  node.decisions = decisions.filter((decision) => this.flowchartIsDecisionForNode(decision, node, channel));
            }
            if (node.type != "mask") {
                  // Tools used to create a mask are not selected by Auto options
                  this.flowchartAddDecisions(node, decisions, node.type == "child" ? node.txt : channel);
            }
      }
}

// Add information of the whole run to the top level node. Status is done, failed,
// canceled or planned.
flowchartRecordRun(status, error = null)
{
      if (this.global.flowchartData == null) {
            return;
      }
      try {
            var run = this.gui.engine.getFlowchartRunInfo();
            run.status = status;
            run.error = error;
            run.actions_after = this.flowchart_pending_actions;     // actions after the last step
            run.thumbnail = this.flowchart_final_thumbnail;
            this.global.flowchartData.run = run;
            this.flowchartAddDecisions(this.global.flowchartData, run.decisions, null);
      } catch (ex) {
            // Details are only information, do not stop processing
            console.warningln("Flowchart: failed to record processing information, " + ex);
      }
      this.flowchartRecordReset();
}

flowchartRecordReset()
{
      this.flowchartOpenNodes = [];
      this.flowchart_pending_log = [];
      this.flowchart_pending_actions = [];
      this.flowchart_final_thumbnail = null;
}

// =============================================================================
// Section: Record enhancements
// =============================================================================

// Enhancements are recorded separately from the flowchart since they are run after
// the flowchart is completed, and they can be applied later many times. The top
// level flowchart node has an element enhancements that is an array of
// { image, date, status, undone, list }
//      image: image id after enhancements
//      status: done or failed
//      undone: true if enhancements were removed using undo
//      list: array of steps, each enhancement is one step. Steps are process nodes
//            with the same details as in the flowchart.
//
// Images have a keyword AutoIntegrateRunId that tells which processing run created
// the image. Enhancements are added to the current flowchart only if the image is
// from the same run. Otherwise a new flowchart that has only enhancements is created.

recordEnhancementsBegin(imageId)
{
      this.flowchartEnhancements = null;
      this.flowchart_last_enhancements = null;
      if (this.global.get_flowchart_data) {
            return;
      }
      this.flowchartRecordReset();
      var win = this.util.findWindow(imageId);
      this.flowchartEnhancements = { image: imageId, date: (new Date()).toISOString(), status: "done", undone: false, list: [] };
      this.flowchart_enhancements_run_id = win != null ? this.util.getKeywordValue(win, "AutoIntegrateRunId") : null;
}

// Start of one enhancement
recordEnhancementBegin(txt)
{
      if (this.flowchartEnhancements == null) {
            return;
      }
      // Short name without parameters, full text is in the log
      var name = txt.replace(/^(Rotate image|Add signature).*$/, "$1").split(/,| using | with | from /)[0];
      var node = this.flowchartRecordNode();
      if (node == null || node.txt != name) {
            this.recordEnhancementEnd();
            node = this.flowchartNewNode("process", name);
            node.start_time = Date.now();
            this.flowchartRecordBegin(node);
            this.flowchartEnhancements.list.push(node);
      }
      node.log.push(txt);
}

recordEnhancementEnd()
{
      var node = this.flowchartRecordNode();
      if (this.flowchartEnhancements != null && node != null) {
            node.end_time = Date.now();
            this.flowchartRecordEnd(node);
      }
}

// Enhancements completed. If separate is true enhancements were applied to an existing
// image, otherwise they were a part of the processing.
recordEnhancementsEnd(imageId, separate)
{
      if (this.flowchartEnhancements == null) {
            return;
      }
      this.recordEnhancementEnd();
      var enhancements = this.flowchartEnhancements;
      this.flowchartEnhancements = null;
      this.flowchartRecordReset();
      enhancements.image = imageId;
      try {
            if (separate) {
                  this.flowchartEnhancementsSelectRun(imageId);
            }
            var win = this.util.findWindow(imageId);
            enhancements.thumbnail = this.flowchartCreateThumbnail(imageId, !separate || (win != null && this.util.findKeywordName(win, "AutoIntegrate")), this.flowchart_final_size);
            this.flowchartAddEnhancements(enhancements);
      } catch (ex) {
            // Details are only information, do not stop processing
            console.warningln("Flowchart: failed to record enhancements, " + ex);
      }
}

// Enhancements failed and the target image is restored
recordEnhancementsCancel()
{
      this.flowchartEnhancements = null;
      this.flowchartRecordReset();
}

// Get information of the last enhancements, used to update undone status
getLastEnhancements()
{
      return this.flowchart_last_enhancements;
}

// Ensure that the current flowchart is for the run that created the image
flowchartEnhancementsSelectRun(imageId)
{
      var run_id = this.flowchart_enhancements_run_id;
      var data = this.global.flowchartData;
      if (run_id == null || data == null || !data.run || data.run.run_id != run_id) {
            if (run_id == null) {
                  run_id = Date.now().toString();
            }
            var run = this.gui.engine.getFlowchartRunInfo();
            // These are from a different run
            run.target = "";
            run.options = [];
            run.decisions = [];
            run.channels = [];
            run.channels_extracted = false;
            run.actions_after = [];
            run.status = "done";
            run.run_id = run_id;
            this.global.flowchartData = this.flowchartNewNode("header", "AutoIntegrate");
            this.global.flowchartData.run = run;
      }
      // Image can be a new image without the keyword
      var win = this.util.findWindow(imageId);
      if (win != null && this.util.getKeywordValue(win, "AutoIntegrateRunId") != run_id) {
            this.util.setFITSKeyword(win, "AutoIntegrateRunId", run_id, "AutoIntegrate processing run");
      }
}

flowchartAddEnhancements(enhancements)
{
      const decision_steps = {
            "noise removal tool": "Noise reduction",
            "deconvolution tool": "Sharpening",
            "star removal tool": "Remove stars",
            "gradient correction tool": "Extract background"
      };
      const tool_processes = { "ABE": "AutomaticBackgroundExtractor" };

      var data = this.global.flowchartData;
      if (data == null || enhancements.list.length == 0) {
            return;
      }
      var decisions = this.gui.engine.auto_decisions;
      for (var i = 0; i < enhancements.list.length; i++) {
            let node = enhancements.list[i];
            node.decisions = decisions.filter((decision) => {
                  if (decision_steps[decision.what] != node.txt) {
                        return false;
                  }
                  var processId = tool_processes[decision.choice] ? tool_processes[decision.choice] : decision.choice;
                  return node.actions.some((action) => action.processId == processId);
            });
      }
      if (!data.enhancements) {
            data.enhancements = [];
      }
      // Undone enhancements cannot be restored after new enhancements are applied
      data.enhancements = data.enhancements.filter((old) => !old.undone);
      data.enhancements.push(enhancements);
      this.flowchart_last_enhancements = enhancements;
}

// =============================================================================
// Section: Record small images
// =============================================================================

// Small images are saved as base64 encoded JPEG files in an element thumbnail
// { data, width, height, image, stretched } in
//      - flowchart nodes that are milestones, like gradient correction
//      - run information, image after the flowchart is completed
//      - enhancements, image after enhancements
// If stretched is true the image is linear and it is stretched only for the thumbnail.

// Create a small image. If nonlinear is false linear images are detected and stretched.
// Returns null if images are not saved or there is an error.
flowchartCreateThumbnail(imageId, nonlinear, max_size = 560)
{
      if (!this.par.flowchart_images.val || this.global.get_flowchart_data) {
            return null;
      }
      var source = imageId ? this.util.findWindow(imageId) : null;
      if (source == null) {
            return null;
      }
      var win = null;
      var filename = File.systemTempDirectory + "/AutoIntegrateThumbnail" + Date.now() + ".jpg";
      try {
            // Use processes directly, these are not processing steps
            var image = source.mainView.image;
            win = new ImageWindow(image.width, image.height, image.numberOfChannels, 32, true, image.isColor, "AutoIntegrateThumbnail");
            win.mainView.beginProcess(UndoFlag.NoSwapFile);
            win.mainView.image.assign(image);
            win.mainView.endProcess();

            var factor = Math.ceil(Math.max(image.width, image.height) / max_size);
            if (factor > 1) {
                  var P = new IntegerResample;
                  P.zoomFactor = -factor;
                  P.downsamplingMode = IntegerResample.Average;
                  P.noGUIMessages = true;
                  P.executeOn(win.mainView, false);
            }
            var stretched = !nonlinear
                            && !this.util.findKeywordName(source, "AutoIntegrateNonLinear")
                            && this.gui.engine.imageIsLinear(win);
            if (stretched) {
                  this.flowchartStretchThumbnail(win.mainView);
            }
            this.util.saveWindowAsJpg(win, filename, 80);
            return { data: File.readFile(filename).toBase64(), width: win.mainView.image.width, height: win.mainView.image.height,
                     image: imageId, stretched: stretched };
      } catch (ex) {
            // Images are only information, do not stop processing
            console.warningln("Flowchart: failed to create a small image of " + imageId + ", " + ex);
            return null;
      } finally {
            if (win != null) {
                  win.forceClose();
            }
            if (File.exists(filename)) {
                  File.remove(filename);
            }
      }
}

// Auto stretch each channel separately
flowchartStretchThumbnail(view)
{
      var image = view.image;
      var rows = [];
      for (var i = 0; i < 5; i++) {
            rows.push([0, 0.5, 1, 0, 1]);
      }
      for (var c = 0; c < Math.min(image.numberOfChannels, 3); c++) {
            image.selectedChannel = c;
            var median = image.median();
            var shadows = Math.max(0, median + this.global.DEFAULT_AUTOSTRETCH_SCLIP * 1.4826 * image.MAD());
            var midtones = Math.mtf(this.global.DEFAULT_AUTOSTRETCH_TBGND, median - shadows);
            rows[image.isColor ? c : 3] = [shadows, midtones, 1, 0, 1];
      }
      image.resetSelections();
      var P = new HistogramTransformation;
      P.H = rows;
      P.executeOn(view, false);
}

recordThumbnail(node, imageId, nonlinear)
{
      if (node && this.flowchart_active) {
            node.thumbnail = this.flowchartCreateThumbnail(imageId, nonlinear);
      }
}

// Record image to the latest integration step
recordIntegrationThumbnail(imageId)
{
      if (!imageId || !this.flowchart_active) {
            return;
      }
      for (var i = this.flowchartOperationList.length - 1; i >= 0; i--) {
            if (/^(ImageIntegration|FastIntegration|DrizzleIntegration)/.test(this.flowchartOperationList[i].txt)) {
                  this.recordThumbnail(this.flowchartOperationList[i], imageId, false);
                  return;
            }
      }
}

// Record image after the flowchart is completed
recordFinalThumbnail(imageId)
{
      if (this.flowchart_active) {
            this.flowchart_final_thumbnail = this.flowchartCreateThumbnail(imageId, true, this.flowchart_final_size);
      }
}

/*

this.setGUI = setGUI;

this.flowchartGraph = flowchartGraph;

this.flowchartOperation = flowchartOperation;
this.flowchartOperationEnd = flowchartOperationEnd;
this.flowchartParentBegin = flowchartParentBegin;
this.flowchartParentEnd = flowchartParentEnd;
this.flowchartChildBegin = flowchartChildBegin;
this.flowchartChildEnd = flowchartChildEnd;
this.flowchartMaskBegin = flowchartMaskBegin;
this.flowchartMaskEnd = flowchartMaskEnd;
this.flowchartInit = flowchartInit;
this.flowchartDone = flowchartDone;
this.flowchartReset = flowchartReset;
this.flowchartPrint = flowchartPrint;

*/

}  /* AutoIntegrateFlowchart*/

#endif  /* AUTOINTEGRATEFLOWCHART_JS */
