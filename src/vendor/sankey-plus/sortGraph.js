import { linkPerpendicularYToLinkSource, linkPerpendicularYToLinkTarget } from "./linkAttributes.js";


// sort ascending links by their source vertical position, y0
export function sortLinkSourceYAscending(link1, link2) {
    return link1.y0 - link2.y0;
}

// sort descending links by their source vertical position, y0
export function sortLinkSourceYDescending(link1, link2) {
    return link2.y0 - link1.y0;
}

// sort ascending links by their target vertical position, y1
export function sortLinkTargetYAscending(link1, link2) {
    return link1.y1 - link2.y1;
}

// sort descending links by their target vertical position, y1
export function sortLinkTargetYDescending(link1, link2) {
    return link2.y1 - link1.y1;
}

// sort links' breadth (ie top to bottom in a column), based on their source nodes' breadths
export function ascendingSourceBreadth(a, b) {
    return ascendingBreadth(a.source, b.source) || a.index - b.index;
}

// sort links' breadth (ie top to bottom in a column), based on their target nodes' breadths
export function ascendingTargetBreadth(a, b) {
    return ascendingBreadth(a.target, b.target) || a.index - b.index;
}

// sort nodes' breadth (ie top to bottom in a column)
// if both nodes have circular links, or both don't have circular links, then sort by the top (y0) of the node
// else push nodes that have top circular links to the top, and nodes that have bottom circular links to the bottom
export function ascendingBreadth(a, b) {
    if (a.partOfCycle === b.partOfCycle) {
      return a.y0 - b.y0;
    } else {
      if (a.circularLinkType === 'top' || b.circularLinkType === 'bottom') {
        return -1;
      } else {
        return 1;
      }
    }
  }


   // sort links based on the distance between the source and tartget node columns
  // if the same, then use Y position of the source node
  export function sortLinkColumnAscending(link1, link2) {
    if (linkColumnDistance(link1) == linkColumnDistance(link2)) {
      return link1.circularLinkType == 'bottom'
        ? sortLinkSourceYDescending(link1, link2)
        : sortLinkSourceYAscending(link1, link2);
    } else {
      return linkColumnDistance(link2) - linkColumnDistance(link1);
    }
  }

  function linkColumnDistance(link) {
    return link.target.column - link.source.column;
  }



export function sortSourceLinks(graph) {
  return placeLinks(graph, true)
}

export function sortTargetLinks(graph) {
  return placeLinks(graph, false)
}

// Each port looks at the opposite column to order its ribbons. Top and
// bottom returns bracket the forward links, with nested turns ordered by span.
function placeLinks(graph, outgoing) {
  const end = outgoing ? "target" : "source"
  const nearY = outgoing ? "y0" : "y1"
  const farY = outgoing ? "y1" : "y0"
  const project = outgoing ? linkPerpendicularYToLinkTarget : linkPerpendicularYToLinkSource
  const side = link => !link.circular ? 0 : link.circularLinkType === "top" ? -1 : 1
  function compare(a, b) {
    const band = side(a)
    if (band !== side(b)) return band - side(b)
    const distance = a[end].column - b[end].column
    if (band) {
      if (distance) return (outgoing ? band : -band) * distance
      const delta = a[end].y1 - b[end].y1
      return outgoing && band > 0 ? -delta : delta
    }
    if (!distance || (a.y0 > a.y1) !== (b.y0 > b.y1)) return a[farY] - b[farY]
    return distance > 0 ? a[farY] - project(b, a) : project(a, b) - b[farY]
  }

  for (const node of graph.nodes) {
    if (outgoing && node.y + (node.y1 - node.y0) > graph.y1) {
      node.y -= node.y + (node.y1 - node.y0) - graph.y1
    }
    const links = (outgoing ? node.sourceLinks : node.targetLinks).slice()
    links.sort((a, b) => a.index - b.index).sort(compare)
    let top = node.y0
    for (const link of links) {
      link[nearY] = top + link.width / 2
      top += link.width
    }
    let below = 0
    for (let i = links.length - 1; i >= 0; i--) {
      const link = links[i]
      if (link.circularLinkType === "bottom") link[nearY] = node.y1 - below - link.width / 2
      below += link.width
    }
  }
  return graph
}
