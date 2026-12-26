import { mount, unmount } from "svelte"
import { chartMount } from "./hosts.js"
import Chart from "./Chart.svelte"

export function attach(node, spec, options) {
  const instance = mount(Chart, { target: node, props: { draw: chartMount(spec), options } })
  return () => unmount(instance)
}
