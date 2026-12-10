# SPDX-FileCopyrightText: The Threadbare Authors
# SPDX-License-Identifier: MPL-2.0
extends Node
## What a StoryStitcher friend does: how they move before you talk to them, and
## what talking to them sets off. Add it as a child of a Talker.
##
## The friend's words are in their dialogue file, under these cues:
## [code]start[/code] (what they say), [code]need[/code] (what they say while you
## still have things to collect) and [code]after[/code] (what they say once
## they have done their part).

enum Then {
	## Stay where they are.
	STAY,
	## Walk along [member walk_path], then stay there.
	WALK,
	## Follow the player around this scene.
	FOLLOW,
	## Leave the scene.
	LEAVE,
}

## Only do their part once everything in the scene has been collected.
@export var need_items: bool = false
@export var then: Then = Then.STAY
## The route walked after talking (its points are in the scene's coordinates).
@export var walk_path: Path2D
## A route walked back and forth until they are talked to.
@export var patrol_path: Path2D
## Wander around where they stand until they are talked to.
@export var wander: bool = false
@export_range(20, 400, 5, "suffix:px/s") var speed: float = 110.0
## When set, talking to them finishes the scene by following this link.
@export var finish: SceneLink
@export var show_pieces: Array[Node]
@export var hide_pieces: Array[Node]

var _done: bool = false
var _cue_in_use: String = ""
var _route: PackedVector2Array = []
var _route_index: int = 0
var _route_step: int = 1
var _moving: bool = false
var _following: bool = false
var _home: Vector2
var _wander_target: Vector2
var _wander_wait: float = 0.0

@onready var npc: NPC = get_parent() as NPC
@onready var _rules: Node = owner.get_node_or_null(^"StoryStitcher")


func _ready() -> void:
	if not npc:
		push_warning("StoryStitcherFriend should be a child of a Talker")
		set_physics_process(false)
		return
	_home = npc.global_position
	_wander_target = _home
	if patrol_path:
		_route = _points(patrol_path)
		_moving = _route.size() > 0
	var area: InteractArea = npc.get_node_or_null(^"%InteractArea")
	if area:
		area.interaction_started.connect(_on_interaction_started)
		area.interaction_ended.connect(_on_interaction_ended)
	if _fact("done"):
		_done = true
		_resume_after()


func _process(_delta: float) -> void:
	var talk: Node = npc.get_node_or_null(^"%TalkBehavior")
	if not talk or not ("dialogue" in talk) or not talk.dialogue:
		return
	var cue := "start"
	var waiting: bool = need_items and _rules != null and not _rules.all_collected()
	if waiting and _has_cue(talk.dialogue, "need"):
		cue = "need"
	elif _done and _has_cue(talk.dialogue, "after"):
		cue = "after"
	if talk.dialogue_cue != cue:
		talk.dialogue_cue = cue


func _physics_process(delta: float) -> void:
	if _following:
		var player := get_tree().get_first_node_in_group(&"player") as Node2D
		if player and npc.global_position.distance_to(player.global_position) > 90.0:
			_step_towards(player.global_position, speed * 1.4)
		else:
			_stand()
		return
	if _moving and _route.size() > 0:
		if _step_towards(_route[_route_index], speed):
			_next_point()
		return
	if wander and not _done:
		_wander_wait -= delta
		if _wander_wait > 0.0:
			_stand()
		elif _step_towards(_wander_target, speed * 0.6):
			_wander_wait = randf_range(1.2, 3.4)
			var angle := randf() * TAU
			_wander_target = _home + Vector2(cos(angle), sin(angle) * 0.7) * randf_range(0, 150)


func _on_interaction_started(_player: Player, _from_right: bool) -> void:
	_moving = false
	_stand()
	var talk: Node = npc.get_node_or_null(^"%TalkBehavior")
	_cue_in_use = talk.dialogue_cue if talk else ""


func _on_interaction_ended() -> void:
	if _done or _cue_in_use == "need" or _cue_in_use == "after":
		if not _done and patrol_path:
			_moving = true
		return
	if need_items and _rules and not _rules.all_collected():
		if patrol_path:
			_moving = true
		return
	_done = true
	_set_fact("done")
	for node: Node in show_pieces:
		if node and _rules:
			_rules.set_piece_visible(node, true)
	for node: Node in hide_pieces:
		if node and _rules:
			_rules.set_piece_visible(node, false)
	match then:
		Then.WALK:
			if walk_path:
				_route = _points(walk_path)
				_route_index = 0
				_route_step = 1
				_moving = _route.size() > 0
		Then.FOLLOW:
			_following = true
		Then.LEAVE:
			var tween := npc.create_tween()
			tween.tween_property(npc, "modulate:a", 0.0, 0.8)
			tween.tween_callback(npc.queue_free)
	if finish:
		finish.switch()


func _resume_after() -> void:
	match then:
		Then.WALK:
			if walk_path:
				var points := _points(walk_path)
				if points.size() > 0:
					npc.global_position = points[points.size() - 1]
		Then.FOLLOW:
			_following = true
		Then.LEAVE:
			npc.queue_free()


func _next_point() -> void:
	if patrol_path and not _done:
		if _route_index + _route_step >= _route.size() or _route_index + _route_step < 0:
			_route_step = -_route_step
		_route_index = clampi(_route_index + _route_step, 0, _route.size() - 1)
	elif _route_index + 1 < _route.size():
		_route_index += 1
	else:
		_moving = false
		_stand()


## Moves towards [param target]; returns true once it is there.
func _step_towards(target: Vector2, step_speed: float) -> bool:
	var to := target - npc.global_position
	if to.length() < 6.0:
		_stand()
		return true
	npc.velocity = to.normalized() * step_speed
	npc.move_and_slide()
	if absf(to.x) > 2.0:
		npc.look_at_side = Enums.LookAtSide.LEFT if to.x < 0 else Enums.LookAtSide.RIGHT
	_play(&"walk")
	return false


func _stand() -> void:
	npc.velocity = Vector2.ZERO
	var sprite: AnimatedSprite2D = npc.get_node_or_null(^"%AnimatedSprite2D")
	if sprite and sprite.animation == &"walk":
		_play(&"idle")


func _play(animation: StringName) -> void:
	var sprite: AnimatedSprite2D = npc.get_node_or_null(^"%AnimatedSprite2D")
	if sprite and sprite.sprite_frames and sprite.sprite_frames.has_animation(animation):
		if sprite.animation != animation:
			sprite.play(animation)


func _points(path: Path2D) -> PackedVector2Array:
	var out := PackedVector2Array()
	if path and path.curve:
		for i: int in path.curve.point_count:
			out.append(path.to_global(path.curve.get_point_position(i)))
	return out


func _has_cue(dialogue: DialogueResource, cue: String) -> bool:
	return cue in dialogue.get_cues()


func _key(what: String) -> String:
	return "%s:%s:%s" % [owner.scene_file_path, owner.get_path_to(npc), what]


func _fact(what: String) -> bool:
	return GameState.quest != null and GameState.quest.facts.get(_key(what), false)


func _set_fact(what: String) -> void:
	if GameState.quest:
		GameState.quest.facts[_key(what)] = true
