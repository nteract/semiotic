import { find } from "./find.js";
import { feedbackOrder } from "./feedbackOrder";
import {
  value,
  linkTargetCenter,
  linkSourceCenter,
  nodeCenter,
} from "./nodeAttributes.js";
import { selfLinking } from "./linkAttributes.js";
import { left, right, center, justify } from "./align.js";
import {
  ascendingBreadth,
  ascendingTargetBreadth,
  ascendingSourceBreadth,
  sortSourceLinks,
  sortTargetLinks,
} from "./sortGraph.js";
import { addCircularPathData } from "./circularPath.js";
import { min, max, sum, mean, group, groups } from "d3-array";

function constant(x) {
  return function () {
    return x;
  };
}

function defaultId(d) {
  return d.index;
}

function defaultNodes(graph) {
  return graph.nodes;
}

function defaultLinks(graph) {
  return graph.links;
}

function computeNodeLinks(graph, id) {
  const nodeByID = new Map()
  graph.nodes.forEach((node, i, nodes) => {
    node.index = i
    node.sourceLinks = []
    node.targetLinks = []
    const key = id(node, i, nodes)
    if (!nodeByID.has(key)) nodeByID.set(key, node)
  })

  graph.links.forEach(function (link, i) {
    link.index = i;
    var source = link.source;
    var target = link.target;
    if (typeof source !== "object") {
      source = link.source = find(nodeByID, source);
    }
    if (typeof target !== "object") {
      target = link.target = find(nodeByID, target);
    }
    source.sourceLinks.push(link);
    target.targetLinks.push(link);
  });
}

function identifyCircles(graph, sortNodes, id) {
  var circularLinkID = 0;
  var order = sortNodes == null ? feedbackOrder(graph.nodes, graph.links, id) : null;
  graph.nodes.forEach(function (node) {
    delete node.circularLinkType;
  });
  graph.links.forEach(function (link) {
    // Clear geometry from earlier layouts when a flow becomes forward again.
    delete link.circularLinkID;
    delete link.circularLinkType;
    delete link.circularPathData;
    delete link._circularWidth;
    delete link._circularStub;
    link.circular = order
      ? order[link.source.index] >= order[link.target.index]
      : !(sortNodes(link.source) < sortNodes(link.target));
    if (link.circular) link.circularLinkID = circularLinkID++;
  });
}

function selectCircularLinkTypes(graph, id) {
  let balance = 0

  graph.links.forEach(function (link) {
    if (link.circular) {
      link.circularLinkType = link.source.circularLinkType || link.target.circularLinkType ||
        (balance < 0 ? "top" : "bottom")
      balance += link.circularLinkType === "top" ? 1 : -1

      link.source.circularLinkType = link.circularLinkType;
      link.target.circularLinkType = link.circularLinkType;
    }
  });

  graph.links.forEach(function (link) {
    if (link.circular) {
      if (link.source.circularLinkType === link.target.circularLinkType || selfLinking(link, id)) {
        link.circularLinkType = link.source.circularLinkType;
      }
    }
  });
}

function computeNodeValues(graph, id) {
  // Topology is constant throughout both relaxation passes. Count each
  // incident return once here, outside the sort and iteration loops.
  const returns = new Uint32Array(graph.nodes.length)
  graph.nodes.forEach(function (node) {
    node.partOfCycle = false;
    node.value = Math.max(
      sum(node.sourceLinks, value),
      sum(node.targetLinks, value)
    );
    for (const links of [node.sourceLinks, node.targetLinks]) {
      for (const link of links) {
        if (link.circular) {
          if (!selfLinking(link, id)) returns[node.index]++
          node.partOfCycle = true
          node.circularLinkType = link.circularLinkType
        }
      }
    }
  })
  return returns
}

function computeNodeDepths(graph, sortNodes, align) {
  if (sortNodes != null && graph.nodes.length) {
    graph.nodes.sort(function (a, b) {
      return sortNodes(a) < sortNodes(b) ? -1 : 1;
    });

    var c = 0;
    var currentSortIndex = sortNodes(graph.nodes[0]);

    graph.nodes.forEach(function (node) {
      c = sortNodes(node) == currentSortIndex ? c : c + 1;
      currentSortIndex =
        sortNodes(node) == currentSortIndex
          ? currentSortIndex
          : sortNodes(node);
      node.column = c;
    });
  }

  // Longest paths in the remaining DAG, visiting each node/link once.
  var indegree = new Int32Array(graph.nodes.length);
  var queue = [];
  var levels = 1;
  graph.nodes.forEach(function (node) {
    node.depth = node.height = 0;
    node.targetLinks.forEach(function (link) {
      if (!link.circular) indegree[node.index]++;
    });
    if (indegree[node.index] === 0) queue.push(node);
  });
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    levels = Math.max(levels, node.depth + 1);
    node.sourceLinks.forEach(function (link) {
      if (link.circular) return;
      link.target.depth = Math.max(link.target.depth, node.depth + 1);
      if (--indegree[link.target.index] === 0) queue.push(link.target);
    });
  }
  for (let i = queue.length - 1; i >= 0; i--) {
    const node = queue[i];
    node.sourceLinks.forEach(function (link) {
      if (!link.circular) node.height = Math.max(node.height, link.target.height + 1);
    });
  }
  graph.nodes.forEach(function (node) {
    node.column = sortNodes == null ? align(node, levels) : node.column;
  });
}

function orderedColumns(graph) {
  return groups(graph.nodes, node => node.column).sort((a, b) => a[0] - b[0]).map(d => d[1])
}

function adjustSankeySize(graph, nodePadding, nodeWidth) {
  const columns = orderedColumns(graph)

  graph.py = nodePadding;

  var ky = min(columns, function (nodes) {
    return (
      (graph.y1 - graph.y0 - (nodes.length - 1) * graph.py) /
      sum(nodes, function (d) {
        return d.value;
      })
    );
  });

  graph.ky = ky;

  graph.links.forEach(function (link) {
    link.width = link.value * graph.ky;
  });

  var maxColumn = max(graph.nodes, function (node) {
    return node.column;
  });

  const stride = maxColumn > 0 ? (graph.x1 - graph.x0 - nodeWidth) / maxColumn : 0
  for (const node of graph.nodes) {
    node.x0 = graph.x0 + node.column * stride
    node.x1 = node.x0 + nodeWidth
  }
}

// Compute the weighted barycenter of a node's connections.
// For nodes in the first column (no target links), use source link targets.
// For other nodes, use target link sources. Returns NaN if no connections.
function barycenter(node) {
  var totalWeight = 0;
  var weightedSum = 0;

  // Pull toward source positions (upstream connections)
  node.targetLinks.forEach(function (link) {
    if (!link.circular) {
      var w = link.value || 1;
      weightedSum += nodeCenter(link.source) * w;
      totalWeight += w;
    }
  });

  // Pull toward target positions (downstream connections)
  node.sourceLinks.forEach(function (link) {
    if (!link.circular) {
      var w = link.value || 1;
      weightedSum += nodeCenter(link.target) * w;
      totalWeight += w;
    }
  });

  return totalWeight > 0 ? weightedSum / totalWeight : NaN;
}

function computeNodeBreadths(graph, nodeSort, returns) {
  const columns = orderedColumns(graph)

  columns.forEach(function (nodes, columnIndex) {
    var nodesLength = nodes.length;

    // Use barycenter ordering to reduce crossings when no custom sort is given.
    // For the first column, fall back to the original heuristic since there
    // are no upstream positions yet. For subsequent columns, sort by the
    // weighted average y-position of connected nodes (barycenter heuristic).
    if (nodeSort) {
      nodes.sort(nodeSort);
    } else if (columnIndex > 0) {
      // Barycenter sort: order nodes by the average y of their connections
      // to minimise link crossings. Nodes without connections keep their
      // relative order via a stable index fallback.
      const rank = node => node.circularLinkType === "top" ? -1 : node.circularLinkType === "bottom" ? 1 : 0
      const weights = new Map(nodes.map(node => {
        const center = barycenter(node)
        return [node, Number.isNaN(center) ? Infinity : center]
      }))
      nodes.sort((a, b) => rank(a) - rank(b) || weights.get(a) - weights.get(b))
    } else {
      // First column: use the original circular-link-aware heuristic
      var optimizedSort = function (a, b) {
        if (a.circularLinkType == b.circularLinkType) {
          return (
            returns[b.index] -
            returns[a.index]
          );
        } else if (
          a.circularLinkType == "top" &&
          b.circularLinkType == "bottom"
        ) {
          return -1;
        } else if (a.circularLinkType == "top" && b.partOfCycle == false) {
          return -1;
        } else if (a.partOfCycle == false && b.circularLinkType == "bottom") {
          return -1;
        }
        return 0;
      };
      nodes.sort(optimizedSort);
    }

    nodes.forEach(function (node, i) {
      const height = node.value * graph.ky
      if (nodesLength === 1 && (node.depth === 0 || node.depth === columns.length - 1)) {
        node.y0 = graph.y1 / 2 - height
      } else if (node.partOfCycle) {
        if (returns[node.index] === 0) node.y0 = graph.y1 / 2 + i
        else node.y0 = node.circularLinkType === "top" ? graph.y0 + i : graph.y1 - height - i
      } else {
        const span = graph.y1 - graph.y0
        node.y0 = graph.y0 === 0 || graph.y1 === 0 ? span / nodesLength * i : span / 2 - nodesLength / 2 + i
      }
      node.y1 = node.y0 + height
    });
  });
}

function resolveCollisionsAndRelax(
  graph,
  nodeSort,
  returns,
  nodePadding,
  iterations
) {
  const columns = orderedColumns(graph)

  resolveCollisions();

  for (var alpha = 1, n = iterations; n > 0; --n) {
    relaxLeftAndRight(alpha *= 0.99)
    resolveCollisions();
  }

  function relaxLeftAndRight(alpha) {
    var columnsLength = columns.length;

    columns.forEach(function (nodes) {
      var n = nodes.length;
      var depth = nodes[0].depth;

      for (const node of nodes) {
        if (!node.sourceLinks.length && !node.targetLinks.length) continue
        const cycle = node.partOfCycle && returns[node.index] > 0
        const height = node.y1 - node.y0
        if (!cycle && n === 1 && (depth === 0 || depth === columnsLength - 1)) {
          node.y0 = graph.y1 / 2 - height / 2
          node.y1 = graph.y1 / 2 + height / 2
        } else if (!cycle && node.targetLinks.length === 1 && node.targetLinks[0].source.sourceLinks.length === 1) {
          node.y0 = node.targetLinks[0].source.y0
          node.y1 = node.y0 + height
        } else {
          const target = mean(node.sourceLinks, linkTargetCenter)
          const source = mean(node.targetLinks, linkSourceCenter)
          const center = target && source ? (target + source) / 2 : target || source
          if (cycle && !center) continue
          // A smaller step keeps returns stable while adjacent columns settle.
          const dy = (center - nodeCenter(node)) * alpha * (cycle ? 0.3 : 1)
          node.y0 += dy
          node.y1 += dy
        }
      }
    })
  }

  function resolveCollisions() {
    columns.forEach(function (nodes) {
      var node,
        dy,
        y = graph.y0,
        n = nodes.length,
        i;

      nodes.sort(nodeSort || ascendingBreadth)

      for (i = 0; i < n; ++i) {
        node = nodes[i];
        dy = y - node.y0;
        if (dy > 0) {
          node.y0 += dy;
          node.y1 += dy;
        }
        y = node.y1 + nodePadding;
      }

      dy = y - nodePadding - graph.y1;
      if (dy > 0) {
        y = node.y0 -= dy;
        node.y1 -= dy;

        for (i = n - 2; i >= 0; --i) {
          node = nodes[i];
          dy = node.y1 + nodePadding - y;
          if (dy > 0) {
            node.y0 -= dy;
            node.y1 -= dy;
          }
          y = node.y0;
        }
      }
    });
  }
}

function computeLinkBreadths(graph) {
  graph.nodes.forEach(function (node) {
    node.sourceLinks.sort(ascendingTargetBreadth);
    node.targetLinks.sort(ascendingSourceBreadth);
  });
  graph.nodes.forEach(function (node) {
    stack(node.sourceLinks, "y0", node)
    stack(node.targetLinks, "y1", node)
  })

  function stack(links, key, node) {
    let top = node.y0, bottom = node.y1
    for (const link of links) {
      if (link.circular) {
        link[key] = bottom - link.width / 2
        bottom -= link.width
      } else {
        link[key] = top + link.width / 2
        top += link.width
      }
    }
  }
}

function fillHeight(graph) {
  var nodes = graph.nodes;
  var links = graph.links;

  var top = false;
  var bottom = false;

  links.forEach(function (link) {
    if (link.circularLinkType == "top") {
      top = true;
    } else if (link.circularLinkType == "bottom") {
      bottom = true;
    }
  });

  if (top == false || bottom == false) {
    var minY0 = min(nodes, function (node) {
      return node.y0;
    });
    var maxY1 = max(nodes, function (node) {
      return node.y1;
    });

    const currentHeight = maxY1 - minY0
    const chartHeight = graph.y1 - graph.y0
    const ratio = chartHeight / currentHeight
    const moveScale = val => ((val - minY0) / currentHeight) * chartHeight + graph.y0

    if (ratio < 1) {
      nodes.forEach(function (node) {
        node.y0 = moveScale(node.y0);
        node.y1 = moveScale(node.y1);
      });

      links.forEach(function (link) {
        link.y0 = moveScale(link.y0);
        link.y1 = moveScale(link.y1);
        link.width = link.width * ratio;
      });
    } else {
      nodes.forEach(function (node) {
        var nodeHeight = node.y1 - node.y0;
        var dy = moveScale(node.y0) - node.y0;
        node.y0 = moveScale(node.y0);
        node.y1 = node.y0 + nodeHeight;
        node.sourceLinks.forEach(function (link) {
          link.y0 = link.y0 + dy;
        });
        node.targetLinks.forEach(function (link) {
          link.y1 = link.y1 + dy;
        });
      });
    }
  }
}

// The frame can apply its complete configuration in one call. Keep the
// chainable API as a wrapper around exactly the same layout.
export function layoutSankey(graph, {
  x0 = 0, y0 = 0, x1, y1, dx, py = 8, pyRatio, id, align, nodeSort, iterations,
  circularGap = 2, baseRadius = 10, verticalMargin = 8
}) {
  graph.x0 = x0;
  graph.y0 = y0;
  graph.x1 = x1;
  graph.y1 = y1;
  graph.py = 0;

  computeNodeLinks(graph, id);
  identifyCircles(graph, nodeSort, id);
  selectCircularLinkTypes(graph, id);
  const returns = computeNodeValues(graph, id)
  computeNodeDepths(graph, nodeSort, align);

  var nodePadding = py;
  if (pyRatio !== null) {
    const maxNodesInColumn = max(group(graph.nodes, node => node.column).values(), column => column.length)
    if (maxNodesInColumn > 1) {
      nodePadding = Math.max(
        1,
        ((y1 - y0) * pyRatio) / (maxNodesInColumn - 1)
      );
    }
  }

  adjustSankeySize(graph, nodePadding, dx);

  // A second relaxation starts with the first pass's link positions.
  for (let pass = 0; pass < 2; pass++) {
    computeNodeBreadths(graph, nodeSort, returns)
    resolveCollisionsAndRelax(graph, nodeSort, returns, nodePadding, iterations)
    computeLinkBreadths(graph)
  }

  sortSourceLinks(graph)
  sortTargetLinks(graph)
  fillHeight(graph);

  addCircularPathData(graph, id, circularGap, baseRadius, verticalMargin);
}

export function sankeyCircular() {
  var x0 = 0,
    y0 = 0,
    x1 = 1,
    y1 = 1;
  var dx = 24;
  var py = 8;
  var pyRatio = null;
  var id = defaultId;
  var align = justify;
  var nodeSort = undefined;
  var iterations = 32;
  var circularGap = 2;
  var baseRadius = 10;
  var verticalMargin = 8;
  var getNodes = defaultNodes;
  var getLinks = defaultLinks;

  function sankey() {
    var graph = {
      nodes: getNodes.apply(null, arguments),
      links: getLinks.apply(null, arguments),
    };
    layoutSankey(graph, {
      x0, y0, x1, y1, dx, py, pyRatio, id, align, nodeSort, iterations,
      circularGap, baseRadius, verticalMargin
    });
    return graph;
  }

  sankey.update = function (graph) {
    computeLinkBreadths(graph);
    addCircularPathData(graph, id, circularGap, baseRadius, verticalMargin);
    return graph;
  };

  sankey.nodeWidth = function (_) {
    return arguments.length ? ((dx = +_), sankey) : dx;
  };

  sankey.nodePadding = function (_) {
    return arguments.length ? ((py = +_), sankey) : py;
  };

  sankey.nodePaddingRatio = function (_) {
    return arguments.length ? ((pyRatio = +_), sankey) : pyRatio;
  };

  sankey.nodes = function (_) {
    return arguments.length
      ? ((getNodes = typeof _ === "function" ? _ : constant(_)), sankey)
      : getNodes;
  };

  sankey.links = function (_) {
    return arguments.length
      ? ((getLinks = typeof _ === "function" ? _ : constant(_)), sankey)
      : getLinks;
  };

  sankey.nodeId = function (_) {
    return arguments.length
      ? ((id = typeof _ === "function" ? _ : constant(_)), sankey)
      : id;
  };

  sankey.nodeAlign = function (_) {
    return arguments.length
      ? ((align = typeof _ === "function" ? _ : constant(_)), sankey)
      : align;
  };

  sankey.nodeSort = function (_) {
    return arguments.length ? ((nodeSort = _), sankey) : nodeSort;
  };

  sankey.iterations = function (_) {
    return arguments.length ? ((iterations = +_), sankey) : iterations;
  };

  sankey.circularLinkGap = function (_) {
    return arguments.length ? ((circularGap = +_), sankey) : circularGap;
  };

  sankey.extent = function (_) {
    return arguments.length
      ? ((x0 = +_[0][0]),
        (y0 = +_[0][1]),
        (x1 = +_[1][0]),
        (y1 = +_[1][1]),
        sankey)
      : [
          [x0, y0],
          [x1, y1],
        ];
  };

  sankey.size = function (_) {
    return arguments.length
      ? ((x0 = y0 = 0), (x1 = +_[0]), (y1 = +_[1]), sankey)
      : [x1 - x0, y1 - y0];
  };

  return sankey;
}

export {
  left as sankeyLeft,
  right as sankeyRight,
  center as sankeyCenter,
  justify as sankeyJustify,
};
