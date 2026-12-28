import { circularRoute } from "./circularRoute"
import { min } from "d3-array";

import { selfLinking } from "./linkAttributes.js";
import { ColumnOccupancy } from "./columnOccupancy";

import {
  sortLinkSourceYAscending,
  sortLinkSourceYDescending,
  sortLinkTargetYAscending,
  sortLinkTargetYDescending,
  sortLinkColumnAscending,
} from "./sortGraph.js";

function horizontalLink(link) {
  var sx = link.source.x1;
  var sy = link.y0;
  var tx = link.target.x0;
  var ty = link.y1;
  var mx = (sx + tx) / 2;
  return "M" + sx + "," + sy + "C" + mx + "," + sy + " " + mx + "," + ty + " " + tx + "," + ty;
}

export function addCircularPathData(
  inputGraph,
  id,
  circularLinkGap,
  baseRadius,
  verticalMargin
) {
  let graph = inputGraph;

  var buffer = 5;

  // Circular flows use the same value-to-width scale as forward flows.
  // The frame scales the complete layout uniformly to fit its viewport.
  const minY = min(graph.links, link => link.source.y0)
  const circular = graph.links.filter(link => link.circular)
  for (const link of circular) {
    link._circularWidth = link.width
    link._circularStub = false
    link.circularPathData = {}
  }
  var sourceCounts = new Map();
  var targetCounts = new Map();
  circular.forEach(function (link) {
    sourceCounts.set(link.source, (sourceCounts.get(link.source) || 0) + 1);
    targetCounts.set(link.target, (targetCounts.get(link.target) || 0) + 1);
  });
  var isolatedSelfLinks = new Set(circular.filter(function (link) {
    return selfLinking(link, id) && sourceCounts.get(link.source) === 1 && targetCounts.get(link.target) === 1;
  }));
  ["top", "bottom"].forEach(function (type) {
    var links = circular.filter(function (link) { return link.circularLinkType === type; });
    calcVerticalBuffer(links.slice(), isolatedSelfLinks, circularLinkGap);
    // Group and sort once per endpoint column, then accumulate radii once.
    ["source", "target"].forEach(function (endpoint) {
      var columns = new Map();
      links.forEach(function (link) {
        var column = link[endpoint].column;
        if (!columns.has(column)) columns.set(column, []);
        columns.get(column).push(link);
      });
      columns.forEach(function (group) {
        group.sort(endpoint === "source"
          ? (type === "bottom" ? sortLinkSourceYDescending : sortLinkSourceYAscending)
          : (type === "bottom" ? sortLinkTargetYDescending : sortLinkTargetYAscending));
        var offset = 0;
        var side = endpoint === "source" ? "right" : "left";
        group.forEach(function (link, i) {
          link.circularPathData[side + "SmallArcRadius"] = baseRadius + link._circularWidth / 2 + offset;
          link.circularPathData[side + "LargeArcRadius"] = baseRadius + link._circularWidth / 2 + i * circularLinkGap + offset;
          offset += link._circularWidth;
        });
      });
    });
  });

  // add the base data for each link
  graph.links.forEach(function (link) {
    if (link.circular) {
      const path = link.circularPathData
      const isolated = isolatedSelfLinks.has(link)
      const bottom = link.circularLinkType === "bottom"
      const sign = bottom ? 1 : -1
      path.arcRadius = link._circularWidth + baseRadius
      path.rightNodeBuffer = path.leftNodeBuffer = buffer
      path.sourceWidth = link.source.x1 - link.source.x0
      path.sourceX = link.source.x0 + path.sourceWidth
      path.targetX = link.target.x0
      path.sourceY = link.y0
      path.targetY = link.y1

      // An isolated self-link needs to clear only its own node.
      if (isolated) {
        path.rightSmallArcRadius = path.rightLargeArcRadius =
          path.leftSmallArcRadius = path.leftLargeArcRadius = baseRadius + link._circularWidth / 2
      }
      const boundary = bottom
        ? isolated ? link.source.y1 : Math.max(graph.y1, link.source.y1, link.target.y1)
        : isolated ? link.source.y0 : minY
      path.verticalFullExtent = boundary + sign * verticalMargin + sign * path.verticalBuffer
      path.verticalRightInnerExtent = path.verticalFullExtent - sign * path.rightLargeArcRadius
      path.verticalLeftInnerExtent = path.verticalFullExtent - sign * path.leftLargeArcRadius
      path.rightInnerExtent = path.sourceX + buffer
      path.leftInnerExtent = path.targetX - buffer
      path.rightFullExtent = path.sourceX + path.rightLargeArcRadius + buffer
      path.leftFullExtent = path.targetX - path.leftLargeArcRadius - buffer
    }

    if (link.circular) {
      link.path = circularRoute(link.circularPathData, link.circularLinkType)
    } else {
      link.path = horizontalLink(link);
    }
  });

  return graph;
}

// creates vertical buffer values per set of top/bottom links
function calcVerticalBuffer(links, isolatedSelfLinks, circularLinkGap) {
  if (links.length === 0) return;
  links.sort(sortLinkColumnAscending);
  var columns = Array.from(new Set(links.flatMap(function (link) {
    return [link.source.column, link.target.column];
  }))).sort(function (a, b) { return a - b; });
  var index = new Map(columns.map(function (column, i) { return [column, i]; }));
  var occupancy = new ColumnOccupancy(columns.length);
  links.forEach(function (link) {
    var source = index.get(link.source.column);
    var target = index.get(link.target.column);
    var lo = Math.min(source, target);
    var hi = Math.max(source, target);
    var buffer = isolatedSelfLinks.has(link) ? 0 : occupancy.query(lo, hi);
    link.circularPathData.verticalBuffer = buffer + link._circularWidth / 2;
    occupancy.reserve(lo, hi, buffer + link._circularWidth + circularLinkGap);
  });
}
