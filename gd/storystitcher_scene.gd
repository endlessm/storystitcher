# SPDX-FileCopyrightText: The Threadbare Authors
# SPDX-License-Identifier: MPL-2.0
extends Node
## The rules of one scene made in StoryStitcher: what finishes it, what there is to
## collect, the player's starting abilities, pieces that appear and disappear, and
## whether the Void unweaves the player.
##
## Everything here can be changed in the Inspector. To make the scene your own,
## you can also delete this node and build the rules with Threadbare's own nodes.

## How the scene is finished, as chosen in StoryStitcher.
enum WinMode {
	## Explore: there is nothing to collect; doors, edges and friends lead on.
	EXPLORE,
	## Reach the goal (collect its thread).
	GOAL,
	## Collect every StoryStitcher pickup; then the thread appears.
	COLLECT,
	## Collect every pickup, then reach the goal.
	BOTH,
}

const PICKUP_GROUP := &"storystitcher_pickup"

@export var win_mode: WinMode = WinMode.EXPLORE

## The CollectibleItem (thread) that finishes this scene, if it has one.
@export var goal: CollectibleItem

## When there is no goal piece, the thread appears where the last pickup was found.
@export var thread_appears_at_last_pickup: bool = true

@export_group("Starting abilities")
## Set the player's abilities when the quest starts (first scene only).
@export var set_starting_abilities: bool = false
@export_flags("Repel:1", "Grapple:16", "Longer thread:32") var starting_abilities: int = 0

@export_group("Pieces")
## Pieces that wait out of the game until a goal or friend brings them in.
@export var start_hidden: Array[Node]

@export_group("The Void")
## When set, touching this Void layer unweaves the player. Leave empty for a Void
## that simply can't be crossed, like water.
@export var unweaving_void: TileMapLayer
## Bridges over the Void are safe to walk on.
@export var bridges: TileMapLayer

var collected: int = 0
var total: int = 0


func _ready() -> void:
	add_to_group(&"storystitcher_scene")
	if set_starting_abilities:
		_apply_starting_abilities()
	for node: Node in start_hidden:
		if node and not _fact(node, "shown"):
			set_piece_visible(node, false, false)
	await get_tree().process_frame
	for node: Node in _all_pieces():
		if _fact(node, "shown"):
			set_piece_visible(node, true, false)
		elif _fact(node, "hidden"):
			set_piece_visible(node, false, false)
	_count_pickups()
	_update_goal(false)


func _physics_process(_delta: float) -> void:
	if not unweaving_void:
		return
	var player := get_tree().get_first_node_in_group(&"player") as Player
	if not player or player.mode == Player.Mode.DEFEATED:
		return
	var cell := unweaving_void.local_to_map(unweaving_void.to_local(player.global_position))
	if unweaving_void.get_cell_source_id(cell) == -1:
		return
	if bridges and bridges.get_cell_source_id(cell) != -1:
		return
	player.defeat(true)


## Called by a pickup when the player finds it.
func pickup_found(pickup: Node2D) -> void:
	collected += 1
	_set_fact(pickup, "collected")
	var left := total - collected
	if left > 0:
		_float_text(pickup.global_position, "%d / %d" % [collected, total])
	else:
		_float_text(pickup.global_position, tr("You found them all!"))
		if goal and win_mode == WinMode.COLLECT and thread_appears_at_last_pickup:
			goal.global_position = pickup.global_position
	_update_goal(true)


func is_collected(pickup: Node) -> bool:
	return _fact(pickup, "collected")


func all_collected() -> bool:
	return collected >= total


## Shows or hides a piece: its picture, its collisions and its behaviour.
func set_piece_visible(node: Node, shown: bool, remember: bool = true) -> void:
	if node is CollectibleItem:
		if shown:
			(node as CollectibleItem).reveal()
		else:
			(node as CollectibleItem).revealed = false
	else:
		if node is CanvasItem:
			(node as CanvasItem).visible = shown
		node.process_mode = Node.PROCESS_MODE_INHERIT if shown else Node.PROCESS_MODE_DISABLED
	if remember:
		_set_fact(node, "shown" if shown else "hidden", true)
		_set_fact(node, "hidden" if shown else "shown", false)


func _apply_starting_abilities() -> void:
	var key := "storystitcher:starting_abilities"
	if GameState.quest:
		if GameState.quest.facts.get(key, false):
			return
		GameState.quest.facts[key] = true
	GameState.player.abilities = starting_abilities


func _count_pickups() -> void:
	total = 0
	collected = 0
	for pickup: Node in get_tree().get_nodes_in_group(PICKUP_GROUP):
		if not owner.is_ancestor_of(pickup):
			continue
		total += 1
		if is_collected(pickup):
			collected += 1


func _update_goal(animate: bool) -> void:
	if not goal or not is_instance_valid(goal):
		return
	if win_mode != WinMode.COLLECT and win_mode != WinMode.BOTH:
		return
	if total == 0:
		return
	if collected < total:
		goal.revealed = false
	elif animate:
		goal.reveal()
	else:
		goal.revealed = true


func _all_pieces() -> Array[Node]:
	var out: Array[Node] = []
	var on_the_ground := owner.get_node_or_null(^"OnTheGround")
	if on_the_ground:
		out.assign(on_the_ground.get_children())
	return out


func _key(node: Node, what: String) -> String:
	return "%s:%s:%s" % [owner.scene_file_path, owner.get_path_to(node), what]


func _fact(node: Node, what: String) -> bool:
	return GameState.quest != null and GameState.quest.facts.get(_key(node, what), false)


func _set_fact(node: Node, what: String, value: bool = true) -> void:
	if GameState.quest:
		GameState.quest.facts[_key(node, what)] = value


func _float_text(at: Vector2, text: String) -> void:
	var label := Label.new()
	label.text = text
	label.z_index = 100
	label.add_theme_font_size_override(&"font_size", 28)
	label.add_theme_color_override(&"font_color", Color(1, 0.98, 0.85))
	label.add_theme_color_override(&"font_outline_color", Color(0.12, 0.1, 0.2))
	label.add_theme_constant_override(&"outline_size", 8)
	owner.add_child(label)
	label.reset_size()
	label.global_position = at + Vector2(-label.size.x / 2, -90)
	var tween := label.create_tween()
	tween.tween_property(label, "position:y", label.position.y - 50, 1.4)
	tween.parallel().tween_property(label, "modulate:a", 0.0, 1.4).set_delay(0.6)
	tween.tween_callback(label.queue_free)
