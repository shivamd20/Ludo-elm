module Main exposing (main)

import Board
import Browser
import Browser.Navigation as Nav
import Html exposing (Html, text)
import Html.Attributes as A
import Html.Keyed
import Json.Decode as D
import Page.History as History
import Page.Home as Home
import Page.Match as Match
import Page.Replay as Replay
import Page.Room as Room
import Route
import Session exposing (Session)
import Ui exposing (Icon(..))
import Url exposing (Url)


type alias Model =
    { key : Nav.Key
    , session : Session
    , page : Page
    }


type Page
    = Home Home.Model
    | Match Match.Model
    | Room Room.Model
    | History History.Model
    | Replay Replay.Model
    | NotFound


type Msg
    = ClickedLink Browser.UrlRequest
    | ChangedUrl Url
    | ToggledSound
    | FromBoard Board.Msg
    | GotSocket Session.SocketEvent
    | HomeMsg Home.Msg
    | MatchMsg Match.Msg
    | RoomMsg Room.Msg
    | HistoryMsg History.Msg
    | ReplayMsg Replay.Msg


main : Program D.Value Model Msg
main =
    Browser.application
        { init = init
        , update = update
        , subscriptions = subscriptions
        , view = view
        , onUrlRequest = ClickedLink
        , onUrlChange = ChangedUrl
        }


init : D.Value -> Url -> Nav.Key -> ( Model, Cmd Msg )
init flags url key =
    let
        session =
            D.decodeValue Session.decoder flags
                |> Result.withDefault { token = "", name = "Player", muted = False, origin = "" }
    in
    open url { key = key, session = session, page = NotFound }


open : Url -> Model -> ( Model, Cmd Msg )
open url model =
    let
        go toPage toMsg ( page, cmd ) =
            ( { model | page = toPage page }, Cmd.map toMsg cmd )

        offline ( next, cmd ) =
            ( next, Cmd.batch [ Session.disconnect, cmd ] )
    in
    case Route.fromUrl url of
        Just Route.Home ->
            offline (go Home HomeMsg (Home.init model.session))

        Just (Route.Match size) ->
            go Match MatchMsg (Match.init model.session (clamp 2 4 size))

        Just (Route.Room code) ->
            offline (go Room RoomMsg (Room.init code))

        Just Route.History ->
            offline (go History HistoryMsg (History.init model.session))

        Just (Route.Replay code) ->
            offline (go Replay ReplayMsg (Replay.init code))

        Nothing ->
            offline ( { model | page = NotFound }, Cmd.none )


update : Msg -> Model -> ( Model, Cmd Msg )
update msg model =
    let
        with toPage toMsg ( page, cmd ) =
            ( { model | page = toPage page }, Cmd.map toMsg cmd )
    in
    case ( msg, model.page ) of
        ( ClickedLink (Browser.Internal url), _ ) ->
            ( model, Nav.pushUrl model.key (Url.toString url) )

        ( ClickedLink (Browser.External href), _ ) ->
            ( model, Nav.load href )

        ( ChangedUrl url, _ ) ->
            open url model

        ( ToggledSound, _ ) ->
            let
                session =
                    model.session

                toggled =
                    { session | muted = not session.muted }
            in
            ( { model | session = toggled }, Session.save toggled )

        ( FromBoard event, Room _ ) ->
            update (RoomMsg (Room.fromBoard event)) model

        ( FromBoard event, Replay _ ) ->
            update (ReplayMsg (Replay.fromBoard event)) model

        ( GotSocket event, Room _ ) ->
            update (RoomMsg (Room.socket event)) model

        ( GotSocket event, Match _ ) ->
            update (MatchMsg (Match.socket event)) model

        ( HomeMsg sub, Home page ) ->
            let
                ( next, session, cmd ) =
                    Home.update model.key sub model.session page
            in
            ( { model | page = Home next, session = session }, Cmd.map HomeMsg cmd )

        ( MatchMsg sub, Match page ) ->
            with Match MatchMsg (Match.update model.key sub page)

        ( RoomMsg sub, Room page ) ->
            with Room RoomMsg (Room.update model.key model.session sub page)

        ( HistoryMsg sub, History page ) ->
            with History HistoryMsg (History.update model.session sub page)

        ( ReplayMsg sub, Replay page ) ->
            with Replay ReplayMsg (Replay.update model.session sub page)

        _ ->
            -- A late reply for a page the player has already left.
            ( model, Cmd.none )


subscriptions : Model -> Sub Msg
subscriptions model =
    Sub.batch
        [ Session.socket GotSocket
        , case model.page of
            Room _ ->
                Sub.map RoomMsg Room.subscriptions

            Replay _ ->
                Sub.map ReplayMsg Replay.subscriptions

            _ ->
                Sub.none
        ]


view : Model -> Browser.Document Msg
view model =
    let
        ( name, title, content ) =
            viewPage model
    in
    { title = title
    , body =
        [ -- The board stays mounted across pages, so the 3D scene is only built once.
          Html.Keyed.node "div"
            [ A.class ("app on-" ++ name) ]
            [ ( "board", Html.map FromBoard (Board.view model.session.muted (boardConfig model.page)) )
            , ( "sound"
              , Html.div [ A.class "sound" ]
                    [ Ui.iconButton
                        (if model.session.muted then
                            { label = "Turn sound on", icon = Muted, onPress = ToggledSound }

                         else
                            { label = "Turn sound off", icon = Sound, onPress = ToggledSound }
                        )
                    ]
              )
            , ( name, content )
            ]
        ]
    }


boardConfig : Page -> Board.Config
boardConfig page =
    case page of
        Room room ->
            Room.board room

        Replay replay ->
            Replay.board replay

        _ ->
            Board.idle


viewPage : Model -> ( String, String, Html Msg )
viewPage model =
    case model.page of
        Home page ->
            ( "home", "Ludo", Html.map HomeMsg (Home.view model.session page) )

        Match page ->
            ( "match", "Finding players · Ludo", Html.map MatchMsg (Match.view page) )

        Room page ->
            ( "room", "Room " ++ page.code ++ " · Ludo", Html.map RoomMsg (Room.view model.session page) )

        History page ->
            ( "history", "Past games · Ludo", Html.map HistoryMsg (History.view page) )

        Replay page ->
            ( "replay", "Replay · Ludo", Html.map ReplayMsg (Replay.view model.session page) )

        NotFound ->
            ( "missing"
            , "Not found · Ludo"
            , Html.main_ [ A.class "centre" ]
                [ Ui.notice "Nothing here"
                    [ Html.p [] [ text "That page does not exist." ]
                    , Ui.linkButton { label = "Go to the start", class = "primary", href = "/" }
                    ]
                ]
            )
