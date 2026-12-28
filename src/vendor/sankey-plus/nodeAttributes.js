export function getNodeID(node, id) {
    return id(node);
}

// return the vertical center of a link's source node
export function linkSourceCenter(link) {
    return nodeCenter(link.source);
}

// return the vertical center of a link's target node
export function linkTargetCenter(link) {
    return nodeCenter(link.target);
}

// return the vertical center of a node
export function nodeCenter(node) {
    return (node.y0 + node.y1) / 2;
  }

// For a given link, return the target node's depth
export function targetDepth(d) {
    return d.target.depth;
}

export function value(d) {
    return d.virtual ? 0 : d.value;
}
