# SPDX-FileCopyrightText: The Threadbare Authors
# SPDX-License-Identifier: MPL-2.0
extends Area2D
## A StoryStitcher collectible: the player picks it up by walking into it.
## The scene's StoryStitcher node counts them, and reveals the thread once
## every one has been found.

const PICKUP_GROUP := &"storystitcher_pickup"

var _rules: Node


func _init() -> void:
	add_to_group(PICKUP_GROUP)


func _ready() -> void:
	collision_layer = 0
	collision_mask = 1
	monitorable = false
	if Engine.is_editor_hint():
		return
	_rules = owner.get_node_or_null(^"StoryStitcher")
	if _rules and _rules.is_collected(self):
		queue_free()
		return
	body_entered.connect(_on_body_entered)


func _on_body_entered(body: Node2D) -> void:
	if body is not Player:
		return
	set_deferred(&"monitoring", false)
	if _rules:
		_rules.pickup_found.call_deferred(self)
	var tween := create_tween()
	tween.tween_property(self, "position:y", position.y - 40, 0.35)
	tween.parallel().tween_property(self, "scale", scale * 1.3, 0.35)
	tween.parallel().tween_property(self, "modulate:a", 0.0, 0.35)
	tween.tween_callback(queue_free)
